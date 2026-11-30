// A DOM just big enough for react-dom's client (the repo has no jsdom), as __tests__/nba-app-reload.test.js builds it:
// tests mount a real component on it, press its buttons through their React props and read the text back.
const noop = () => {};

function makeDom({ hash = '', pathname = '/' } = {}) {
  const doc = { nodeType: 9, nodeName: '#document', activeElement: null, addEventListener: noop, removeEventListener: noop, querySelector: () => null, documentElement: { style: { setProperty: noop } } };
  class Node {
    constructor(type, name) {
      Object.assign(this, { nodeType: type, nodeName: name, tagName: name, ownerDocument: doc, childNodes: [], parentNode: null, attributes: {}, namespaceURI: 'http://www.w3.org/1999/xhtml', nodeValue: null });
      const st = {};
      this.style = new Proxy(st, { get: (t, k) => (k === 'setProperty' ? (n, v) => { t[n] = v; } : k === 'removeProperty' ? (n) => { delete t[n]; } : t[k]), set: (t, k, v) => { t[k] = v; return true; } });
    }
    appendChild(c) { if (c.parentNode) c.parentNode.removeChild(c); this.childNodes.push(c); c.parentNode = this; return c; }
    insertBefore(c, ref) { if (c.parentNode) c.parentNode.removeChild(c); const i = this.childNodes.indexOf(ref); this.childNodes.splice(i < 0 ? this.childNodes.length : i, 0, c); c.parentNode = this; return c; }
    removeChild(c) { const i = this.childNodes.indexOf(c); if (i >= 0) this.childNodes.splice(i, 1); c.parentNode = null; return c; }
    setAttribute(k, v) { this.attributes[k] = String(v); }
    removeAttribute(k) { delete this.attributes[k]; }
    getAttribute(k) { return k in this.attributes ? this.attributes[k] : null; }
    hasAttribute(k) { return k in this.attributes; }
    addEventListener() {} removeEventListener() {} focus() {} blur() {} contains() { return false; }
    get firstChild() { return this.childNodes[0] || null; }
    get lastChild() { return this.childNodes[this.childNodes.length - 1] || null; }
    get nextSibling() { const s = this.parentNode ? this.parentNode.childNodes : []; return s[s.indexOf(this) + 1] || null; }
    get textContent() { return this.nodeType === 3 ? String(this.nodeValue ?? '') : this.childNodes.map((c) => c.textContent).join(''); }
    set textContent(v) { if (this.nodeType === 3) { this.nodeValue = v; return; } for (const c of this.childNodes) c.parentNode = null; this.childNodes = []; if (v !== '' && v != null) this.appendChild(doc.createTextNode(String(v))); }
    get value() { return this._value !== undefined ? this._value : (this.attributes.value ?? ''); }
    set value(v) { this._value = v; }
    get options() { const out = []; const walk = (n) => { for (const c of n.childNodes) { if (c.nodeName === 'OPTION') out.push(c); walk(c); } }; walk(this); return out; }
  }
  doc.createElement = (t) => new Node(1, String(t).toUpperCase());
  doc.createElementNS = (ns, t) => { const n = new Node(1, String(t)); n.namespaceURI = ns; return n; };
  doc.createTextNode = (text) => { const n = new Node(3, '#text'); n.nodeValue = text; return n; };
  doc.createComment = (text) => { const n = new Node(8, '#comment'); n.nodeValue = text; return n; };
  const listeners = {};
  const win = {
    document: doc, HTMLIFrameElement: function HTMLIFrameElement() {}, navigator: { userAgent: 'node' }, location: { hash, pathname, protocol: 'http:' }, scrollTo: noop, confirm: () => true,
    addEventListener: (k, f) => { (listeners[k] ||= new Set()).add(f); }, removeEventListener: (k, f) => { listeners[k]?.delete(f); },
    dispatchEvent: (e) => { for (const f of listeners[e.type] || []) f(e); return true; },
  };
  return { doc, win, container: doc.createElement('div') };
}

/** The props React holds for a rendered node (its onClick, disabled …). */
const propsOf = (node) => node[Object.keys(node).find((x) => x.startsWith('__reactProps$'))];
const findAll = (root, test) => { const out = []; const walk = (n) => { for (const c of n.childNodes) { if (c.nodeType === 1 && test(c)) out.push(c); walk(c); } }; walk(root); return out; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

module.exports = { makeDom, propsOf, findAll, sleep };
