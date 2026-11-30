'use strict';

const assert = require('node:assert/strict');
const Module = require('node:module');

const originalLoad = Module._load;
let requests = [];
Module._load = function patchedLoad(request, parent, isMain) {
  if (request === 'axios') {
    return {
      post: async (url, body, options) => {
        requests.push({ url, body, options });
        return {
          data: {
            data: {
              products: {
                nodes: [{
                  id: 'gid://shopify/Product/1',
                  title: 'Faro derecho Nissan Versa 2015',
                  handle: 'faro-derecho-nissan-versa-2015',
                  vendor: 'SPR',
                  productType: 'Iluminación',
                  tags: ['Nissan', 'Versa'],
                  descriptionHtml: '<p>Faro delantero</p>',
                  featuredImage: { url: 'https://cdn.shopify.com/faro.jpg' },
                  variants: {
                    nodes: [{
                      id: 'gid://shopify/ProductVariant/1',
                      title: 'Default Title',
                      sku: 'FARO-VERSA-2015-D',
                      price: '1250.00',
                      compareAtPrice: null,
                      inventoryQuantity: 3,
                      availableForSale: true
                    }]
                  }
                }],
                pageInfo: { hasNextPage: false, endCursor: null }
              }
            }
          }
        };
      }
    };
  }
  return originalLoad(request, parent, isMain);
};

process.env.SHOPIFY_STORE_DOMAIN = 'spr-test.myshopify.com';
process.env.SHOPIFY_ADMIN_ACCESS_TOKEN = 'test-token';
process.env.SHOPIFY_API_VERSION = '2026-07';
process.env.SHOPIFY_ADMIN_CATALOG_PAGE_SIZE = '25';

const catalog = require('../shopify-admin-catalog');

async function run() {
  assert.equal(catalog.isConfigured(), true);
  const result = await catalog.searchProducts('FARO-VERSA-2015-D');
  assert.equal(result.length, 1);
  assert.equal(result[0].source, 'shopify_admin_graphql');
  assert.equal(result[0].variants[0].sku, 'FARO-VERSA-2015-D');
  assert.equal(result[0].variants[0].inventory_quantity, 3);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].options.headers['X-Shopify-Access-Token'], 'test-token');
  assert.match(requests[0].body.variables.query, /^status:active /);
  console.log('shopify-admin-catalog: ok');
}

run()
  .catch(error => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => {
    Module._load = originalLoad;
  });
