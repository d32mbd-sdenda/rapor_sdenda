import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';

function removeInjectedNetlifyStamp() {
  const rootEl = document.getElementById('root');
  if (!rootEl) return;

  const isNetlifyNode = (node: Element): boolean => {
    if (node === rootEl || rootEl.contains(node)) return false;
    const tag = node.tagName.toLowerCase();
    if (tag === 'script' || tag === 'style' || tag === 'link') return false;

    const id = node.id || '';
    const cls = typeof node.className === 'string' ? node.className : '';
    const src = node.getAttribute('src') || '';
    const href = node.getAttribute('href') || '';
    const text = (node.textContent || '').trim();

    if (/netlify/i.test(id) || /netlify/i.test(cls)) return true;
    if (/netlify/i.test(src) || /netlify\.com/i.test(href)) return true;
    if (/powered\s*by\s*netlify/i.test(text)) return true;
    if (node.hasAttribute('data-netlify-deploy-id')) return true;
    return false;
  };

  Array.from(document.body.children).forEach((child) => {
    if (isNetlifyNode(child)) {
      child.remove();
    }
  });
}

removeInjectedNetlifyStamp();

const stampObserver = new MutationObserver(() => {
  removeInjectedNetlifyStamp();
});
stampObserver.observe(document.body, {childList: true});

createRoot(document.getElementById('root')!).render(<App />);
