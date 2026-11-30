'use strict';

const axios = require('axios');

const DEFAULT_API_VERSION = '2026-07';
const DEFAULT_PAGE_SIZE = 50;
const DEFAULT_MAX_PAGES = 4;

// Keep this query deliberately small enough for the webhook path. The Admin
// API is the authoritative source for product metadata, variant prices and
// aggregate sellable inventory; the public Shopify search remains a fallback
// for stores that have not granted the Admin scopes yet.
const PRODUCTS_QUERY = `
  query JarvisProducts($first: Int!, $after: String, $query: String) {
    products(first: $first, after: $after, query: $query, sortKey: TITLE) {
      nodes {
        id
        title
        handle
        vendor
        productType
        tags
        descriptionHtml
        featuredImage { url }
        variants(first: 100) {
          nodes {
            id
            title
            sku
            price
            compareAtPrice
            inventoryQuantity
            availableForSale
          }
        }
      }
      pageInfo { hasNextPage endCursor }
    }
  }
`;

function getConfig() {
  const rawDomain = String(process.env.SHOPIFY_STORE_DOMAIN || '').trim();
  const domain = rawDomain
    .replace(/^https?:\/\//i, '')
    .replace(/\/.*$/, '')
    .trim();
  return {
    domain,
    token: String(process.env.SHOPIFY_ADMIN_ACCESS_TOKEN || '').trim(),
    apiVersion: String(
      process.env.SHOPIFY_ADMIN_API_VERSION || process.env.SHOPIFY_API_VERSION || DEFAULT_API_VERSION
    ).trim(),
    timeoutMs: Math.max(3000, Number(process.env.SHOPIFY_ADMIN_CATALOG_TIMEOUT_MS || 9000)),
    pageSize: Math.max(1, Math.min(100, Number(process.env.SHOPIFY_ADMIN_CATALOG_PAGE_SIZE || DEFAULT_PAGE_SIZE))),
    maxPages: Math.max(1, Math.min(8, Number(process.env.SHOPIFY_ADMIN_CATALOG_MAX_PAGES || DEFAULT_MAX_PAGES)))
  };
}

function isConfigured() {
  const { domain, token } = getConfig();
  return Boolean(domain && token);
}

function configSummary() {
  const config = getConfig();
  return {
    configured: Boolean(config.domain && config.token),
    domain: config.domain || null,
    api_version: config.apiVersion,
    page_size: config.pageSize,
    max_pages: config.maxPages,
    token_present: Boolean(config.token)
  };
}

function moneyAmount(value) {
  if (value && typeof value === 'object' && value.amount !== undefined) return value.amount;
  return value ?? null;
}

function normalizeProduct(product, searchText = '') {
  const variants = Array.isArray(product?.variants?.nodes) ? product.variants.nodes : [];
  const normalizedSearch = String(searchText || '').trim().toLowerCase();
  const selectedVariant = variants.find(variant => {
    const sku = String(variant?.sku || '').trim().toLowerCase();
    return Boolean(sku && normalizedSearch.includes(sku));
  });
  const orderedVariants = selectedVariant
    ? [selectedVariant, ...variants.filter(variant => variant !== selectedVariant)]
    : variants;
  return {
    id: product?.id || '',
    title: product?.title || '',
    handle: product?.handle || '',
    vendor: product?.vendor || '',
    product_type: product?.productType || '',
    tags: Array.isArray(product?.tags) ? product.tags.join(' ') : String(product?.tags || ''),
    body_html: product?.descriptionHtml || '',
    featured_image: product?.featuredImage?.url || '',
    source: 'shopify_admin_graphql',
    variants: orderedVariants.map(variant => ({
      id: variant?.id || '',
      title: variant?.title || '',
      sku: variant?.sku || '',
      price: moneyAmount(variant?.price),
      compare_at_price: moneyAmount(variant?.compareAtPrice),
      inventory_quantity: variant?.inventoryQuantity ?? null,
      available: variant?.availableForSale !== false
    }))
  };
}

function buildSearchQuery(searchText) {
  const text = String(searchText || '').replace(/\s+/g, ' ').trim();
  return text ? `status:active ${text}` : 'status:active';
}

async function graphqlRequest(config, variables, searchQuery) {
  const url = `https://${config.domain}/admin/api/${config.apiVersion}/graphql.json`;
  try {
    const response = await axios.post(
      url,
      { query: PRODUCTS_QUERY, variables: { ...variables, query: searchQuery } },
      {
        timeout: config.timeoutMs,
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'X-Shopify-Access-Token': config.token,
          'User-Agent': 'DT Bot Core / JARVIS Shopify Admin catalog'
        }
      }
    );
    if (Array.isArray(response.data?.errors) && response.data.errors.length) {
      const messages = response.data.errors.map(error => error?.message).filter(Boolean).join('; ');
      throw new Error(`Shopify Admin GraphQL: ${messages || 'respuesta con errores'}`);
    }
    const connection = response.data?.data?.products;
    if (!connection || !Array.isArray(connection.nodes)) {
      throw new Error('Shopify Admin GraphQL no devolvió products');
    }
    return connection;
  } catch (error) {
    if (error.response?.data?.errors) {
      const messages = error.response.data.errors.map(item => item?.message).filter(Boolean).join('; ');
      throw new Error(`Shopify Admin GraphQL: ${messages || `HTTP ${error.response.status}`}`);
    }
    throw new Error(`Shopify Admin catalog request failed: ${error.message}`);
  }
}

async function searchProducts(searchText, options = {}) {
  if (!isConfigured()) return [];

  const config = getConfig();
  const maxPages = Math.max(1, Math.min(config.maxPages, Number(options.maxPages || config.maxPages)));
  const pageSize = Math.max(1, Math.min(config.pageSize, Number(options.pageSize || config.pageSize)));
  const cleanText = String(searchText || '').replace(/\s+/g, ' ').trim();
  const primaryQuery = buildSearchQuery(cleanText);
  let after = null;
  const products = [];

  for (let page = 0; page < maxPages; page += 1) {
    let connection;
    try {
      connection = await graphqlRequest(config, { first: pageSize, after }, primaryQuery);
    } catch (primaryError) {
      // Shopify's search parser is strict for some punctuation. Retry once
      // without the status qualifier before surfacing a real integration error.
      if (!cleanText || primaryQuery === cleanText) throw primaryError;
      connection = await graphqlRequest(config, { first: pageSize, after }, cleanText);
    }

    products.push(...connection.nodes.map(product => normalizeProduct(product, cleanText)));
    const pageInfo = connection.pageInfo || {};
    if (!pageInfo.hasNextPage || !pageInfo.endCursor) break;
    after = pageInfo.endCursor;
  }

  return products.filter(product => product.title);
}

module.exports = {
  configSummary,
  isConfigured,
  searchProducts
};
