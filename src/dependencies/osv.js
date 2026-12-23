/**
 * OSV Client Module
 * Looks up known vulnerabilities in the OSV database (https://osv.dev)
 */

const axios = require('axios');

const API_URL = 'https://api.osv.dev/v1';
const TIMEOUT = 30000;
const QUERIES_PER_REQUEST = 500;
const PARALLEL_REQUESTS = 10;

/**
 * Find the known vulnerabilities of packages
 * @param {Array<{ecosystem: string, name: string, version: string}>} packages - Packages to look up
 * @returns {Promise<Array<Array<Object>>>} OSV records for each package, in the same order
 */
async function findAdvisories(packages) {
  const idsByPackage = packages.map(() => new Set());
  
  let pending = packages.map(({ ecosystem, name, version }, index) =>
    ({ index, query: { package: { ecosystem, name }, version } }));
  while (pending.length > 0) {
    const batch = pending.slice(0, QUERIES_PER_REQUEST);
    pending = pending.slice(QUERIES_PER_REQUEST);
    
    const { results } = await request('post', '/querybatch', { queries: batch.map(({ query }) => query) });
    if (!Array.isArray(results) || results.length !== batch.length) {
      throw new Error('unexpected response from the OSV database');
    }
    results.forEach((result, position) => {
      const { index, query } = batch[position];
      const { vulns = [], next_page_token: pageToken } = result || {};
      vulns.forEach(({ id }) => idsByPackage[index].add(id));
      if (pageToken) pending.push({ index, query: { ...query, page_token: pageToken } });
    });
  }
  
  // The batch query only returns IDs
  const records = new Map();
  const ids = [...new Set(idsByPackage.flatMap(set => [...set]))];
  const worker = async () => {
    while (ids.length > 0) {
      const id = ids.pop();
      records.set(id, await request('get', `/vulns/${encodeURIComponent(id)}`));
    }
  };
  try {
    await Promise.all(Array.from({ length: PARALLEL_REQUESTS }, worker));
  } catch (error) {
    // Stop the other workers too
    ids.length = 0;
    throw error;
  }
  
  return idsByPackage.map(set => [...set].map(id => records.get(id)).filter(record => !record.withdrawn));
}

async function request(method, path, data, retry = true) {
  try {
    const response = await axios({ method, url: `${API_URL}${path}`, data, timeout: TIMEOUT });
    return response.data;
  } catch (error) {
    const status = error.response && error.response.status;
    // Client errors stay the same on a second try
    if (retry && (!status || status >= 500)) return request(method, path, data, false);
    throw error;
  }
}

module.exports = { findAdvisories };
