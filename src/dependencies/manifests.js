/**
 * Dependency Manifests Module
 * Reads package names and versions from dependency files
 *
 * Each parser returns { dependencies, unpinned }. "unpinned" counts the
 * dependencies whose version the file does not settle, which cannot be looked up.
 */

const path = require('path');

const NPM = 'npm';
const PYPI = 'PyPI';
const MAVEN = 'Maven';

const LOCK_FILES = ['npm-shrinkwrap.json', 'package-lock.json'];
const REQUIREMENTS_FILE = /^requirements([-_.].*)?\.txt$/i;

function isManifest(filePath) {
  const name = path.basename(filePath);
  return name === 'package.json' || name === 'pom.xml' || LOCK_FILES.includes(name) || REQUIREMENTS_FILE.test(name);
}

function isLockFile(filePath) {
  return LOCK_FILES.includes(path.basename(filePath));
}

/**
 * Read the dependencies in a manifest
 * @param {string} filePath - Path to the manifest
 * @param {string} content - File content
 * @returns {{dependencies: Array<Object>, unpinned: number}} Each dependency has an
 *   ecosystem, name, version and line, and a range if the version is its lowest match
 */
function parseManifest(filePath, content) {
  const name = path.basename(filePath);
  if (name === 'package.json') return parsePackageJson(content);
  if (name === 'pom.xml') return parsePom(content);
  if (isLockFile(filePath)) return parsePackageLock(content);
  return parseRequirements(content);
}

function parsePackageJson(content) {
  const pkg = parseJson(content);
  const lines = content.split(/\r?\n/);
  const dependencies = [];
  let unpinned = 0;
  
  for (const field of ['dependencies', 'devDependencies', 'optionalDependencies']) {
    for (const [key, value] of Object.entries(pkg[field] || {})) {
      // Local folders have no published version
      if (typeof value !== 'string' || /^(file|link|workspace|portal):/.test(value)) continue;
      
      // An alias installs another package: "npm:<name>@<range>"
      const alias = /^npm:(@?[^@]+)@(.+)$/.exec(value);
      const name = alias ? alias[1] : key;
      const range = (alias ? alias[2] : value).trim();
      
      const match = /^(\^|~|=)?\s*v?(\d+)(?:\.(\d+))?(?:\.(\d+)([-+][\w.+-]+)?)?$/.exec(range);
      if (!match) {
        unpinned++;
        continue;
      }
      const [, operator, major, minor = '0', patch, suffix = ''] = match;
      const exact = patch !== undefined && (!operator || operator === '=');
      const line = lines.findIndex(text => text.includes(JSON.stringify(key)) && text.includes(JSON.stringify(value)));
      dependencies.push({
        ecosystem: NPM,
        name,
        version: `${major}.${minor}.${patch || '0'}${suffix}`,
        ...(exact ? {} : { range }),
        line: Math.max(line, 0) + 1,
      });
    }
  }
  return { dependencies, unpinned };
}

function parsePackageLock(content) {
  const lock = parseJson(content);
  const lines = content.split(/\r?\n/);
  const dependencies = [];
  
  // Line of each entry. Names repeat in version 1 files, so those also use the version.
  const entryLines = new Map();
  lines.forEach((text, index) => {
    const entry = /^\s*("(?:[^"\\]|\\.)+"):\s*\{/.exec(text);
    if (!entry) return;
    const version = /"version":\s*("[^"]*")/.exec(`${text}${lines[index + 1] || ''}`);
    for (const key of [entry[1], `${entry[1]} ${version && version[1]}`]) {
      if (!entryLines.has(key)) entryLines.set(key, index + 1);
    }
  });
  
  const add = (key, name, entry) => {
    // Packages from Git, a folder or a file are not the published ones
    const published = !entry.link && /^\d/.test(entry.version || '')
      && (!entry.resolved || /^https?:/.test(entry.resolved));
    if (!published) return;
    const quoted = JSON.stringify(key);
    dependencies.push({
      ecosystem: NPM,
      name,
      version: entry.version,
      line: entryLines.get(`${quoted} ${JSON.stringify(entry.version)}`) || entryLines.get(quoted) || 1,
    });
  };
  
  if (lock.packages) {
    for (const [key, entry] of Object.entries(lock.packages)) {
      const start = key.lastIndexOf('node_modules/');
      // Other entries are the project itself and its workspaces
      if (start !== -1) add(key, entry.name || key.slice(start + 'node_modules/'.length), entry);
    }
  } else {
    const walk = entries => {
      for (const [name, entry] of Object.entries(entries || {})) {
        const alias = /^npm:(@?[^@]+)@(.+)$/.exec(entry.version || '');
        add(name, alias ? alias[1] : name, alias ? { ...entry, version: alias[2] } : entry);
        walk(entry.dependencies);
      }
    };
    walk(lock.dependencies);
  }
  return { dependencies, unpinned: 0 };
}

function parseRequirements(content) {
  const dependencies = [];
  let unpinned = 0;
  
  content.split(/\r?\n/).forEach((text, index) => {
    // Drop the comment, the environment marker and options such as --hash
    const requirement = text.replace(/(^|\s)#.*$/, '').split(';')[0].split(/\s--|\\$/)[0].trim();
    const match = /^([a-z0-9](?:[\w.-]*[a-z0-9])?)\s*(?:\[[^\]]*\])?\s*(.*)$/i.exec(requirement);
    // Local files and links have no published version
    if (!match || /^@|^[/\\:]/.test(match[2])) return;
    
    const specifier = match[2].replace(/^\((.*)\)$/, '$1').trim();
    const version = /^(===?|~=)\s*v?(\d[\w.!+-]*)$/.exec(specifier);
    if (!version) {
      unpinned++;
      return;
    }
    dependencies.push({
      ecosystem: PYPI,
      name: match[1].toLowerCase().replace(/[-_.]+/g, '-'),
      version: version[2],
      ...(version[1] === '~=' ? { range: specifier } : {}),
      line: index + 1,
    });
  });
  return { dependencies, unpinned };
}

function parsePom(content) {
  // Blank out comments, but keep line breaks so that line numbers stay right
  const blank = text => text.replace(/[^\n]/g, ' ');
  const xml = content.replace(/<!--[\s\S]*?-->/g, blank);
  const readTag = (text, tag) => {
    const match = new RegExp(`<${tag}>\\s*([^<]*?)\\s*</${tag}>`).exec(text);
    return match && match[1];
  };
  
  const properties = new Map();
  for (const [, block] of xml.matchAll(/<properties>([\s\S]*?)<\/properties>/g)) {
    for (const [, name, value] of block.matchAll(/<([\w.-]+)>\s*([^<]*?)\s*<\/\1>/g)) properties.set(name, value);
  }
  
  // The project's own coordinates are outside the sections that hold other ones
  const parent = (/<parent>([\s\S]*?)<\/parent>/.exec(xml) || [])[1] || '';
  const own = xml.replace(/<(parent|dependencies|dependencyManagement|build|profiles|reporting)>[\s\S]*?<\/\1>/g, '');
  for (const field of ['groupId', 'version']) {
    const value = readTag(own, field) || readTag(parent, field);
    if (value) properties.set(`project.${field}`, value);
  }
  
  const resolve = (value, depth = 0) => value && depth < 5 && value.includes('${')
    ? resolve(value.replace(/\$\{([^}]+)\}/g, (text, name) => properties.has(name) ? properties.get(name) : text), depth + 1)
    : value;
  
  const dependencies = [];
  const withoutVersion = [];
  for (const match of xml.matchAll(/<dependency>[\s\S]*?<\/dependency>/g)) {
    const block = match[0].replace(/<exclusions>[\s\S]*?<\/exclusions>/g, blank);
    const name = `${resolve(readTag(block, 'groupId'))}:${resolve(readTag(block, 'artifactId'))}`;
    const version = resolve(readTag(block, 'version'));
    if (!version || !/^\d[\w.+-]*$/.test(version)) {
      withoutVersion.push(name);
      continue;
    }
    const offset = match.index + block.indexOf('<version>');
    dependencies.push({ ecosystem: MAVEN, name, version, line: xml.slice(0, offset).split('\n').length });
  }
  
  // A dependency can take its version from dependencyManagement in the same file
  const known = new Set(dependencies.map(dependency => dependency.name));
  return { dependencies, unpinned: withoutVersion.filter(name => !known.has(name)).length };
}

function parseJson(content) {
  const value = JSON.parse(content.replace(/^\uFEFF/, ''));
  if (typeof value !== 'object' || value === null) throw new Error('not a JSON object');
  return value;
}

module.exports = {
  isManifest,
  isLockFile,
  parseManifest,
};
