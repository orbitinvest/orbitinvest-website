import React, { useEffect, useRef } from 'react';
import { useI18n } from '../lib/i18n';
import {
  getCachedClientTranslation,
  requestDynamicTranslation,
} from '../lib/translationClient';
import type { LanguageCode } from '../types';

interface AutoDomTranslatorProps {
  enabled: boolean;
}

const SKIP_TAGS = new Set([
  'SCRIPT',
  'STYLE',
  'NOSCRIPT',
  'SVG',
  'PATH',
  'CODE',
  'PRE',
  'INPUT',
  'TEXTAREA',
  'SELECT',
  'OPTION',
  'IFRAME',
  'CANVAS',
  'VIDEO',
  'AUDIO',
]);

// Skip pure numbers, currencies, percentages, dates, reference codes, tickers, emails, URLs
const PURE_FINANCIAL_OR_CODE_RE =
  /^[\s$€£¥₦₹0-9.,%+\-/:()·•—–|#@]+$|^(?:DEP|WDR|INV|TKT|TX|ORD|REF)-[A-Z0-9_-]+$|^https?:\/\/|^[^\s@]+@[^\s@]+\.[^\s@]+$|^(?:ORBITINVEST|TSLA|NASDAQ:\s*TSLA|SPCX|NASDAQ:\s*SPCX|SpaceX|BTC|USDT|USD|EUR|GBP|TRC20|ERC20|BEP20|TMS|OMP|CMBX|ORBIT XP)$/i;

function shouldSkipElement(el: Element | null): boolean {
  let cur: Element | null = el;
  while (cur) {
    if (SKIP_TAGS.has(cur.tagName)) return true;
    if (cur.getAttribute('data-no-translate') === 'true') return true;
    if (cur.getAttribute('contenteditable') === 'true') return true;
    if (cur.getAttribute('role') === 'listbox' || cur.getAttribute('role') === 'option') return true;
    // Never mutate monospace financial numbers / wallet addresses / hashes
    if (typeof cur.className === 'string' && cur.className.includes('font-mono')) return true;
    cur = cur.parentElement;
  }
  return false;
}

function isTranslatableText(raw: string): boolean {
  const trimmed = raw.trim();
  if (trimmed.length < 3 || trimmed.length > 1800) return false;
  if (PURE_FINANCIAL_OR_CODE_RE.test(trimmed)) return false;
  // Must contain at least two Latin letters (avoids re-translating already localized Arabic/Chinese/Hindi text)
  if (!/[A-Za-z]{2,}/.test(trimmed)) return false;
  return true;
}

/**
 * React-safe dynamic UI translator that translates remaining unlocalized text nodes
 * on customer & visitor views into the active language via the server financial-safe
 * translation pipeline, while strictly preserving numbers, currencies, dates, and codes.
 */
export const AutoDomTranslator: React.FC<AutoDomTranslatorProps> = ({ enabled }) => {
  const { language, languageSettings } = useI18n();
  const originalTextMapRef = useRef<WeakMap<Text, string>>(new WeakMap());
  const translatedNodesRef = useRef<Set<Text>>(new Set());
  const nodeAppliedLangRef = useRef<WeakMap<Text, LanguageCode>>(new WeakMap());
  const inFlightNodesRef = useRef<WeakSet<Text>>(new WeakSet());

  const active = enabled && languageSettings.autoTranslatePlatform !== false;

  useEffect(() => {
    if (typeof document === 'undefined') return;

    const restoreAllNodes = () => {
      for (const node of Array.from(translatedNodesRef.current)) {
        const orig = originalTextMapRef.current.get(node);
        if (typeof orig === 'string' && node.isConnected && node.nodeValue !== orig) {
          node.nodeValue = orig;
        }
        nodeAppliedLangRef.current.delete(node);
        if (!node.isConnected) {
          translatedNodesRef.current.delete(node);
        }
      }
    };

    if (!active || language === 'en') {
      restoreAllNodes();
      return;
    }

    let cancelled = false;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;

    const scanAndTranslate = () => {
      if (cancelled || typeof document === 'undefined' || !document.body) return;
      const root = document.getElementById('root') || document.body;
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      const candidates: Array<{ node: Text; original: string; leading: string; trailing: string }> = [];

      let currentNode = walker.nextNode();
      while (currentNode) {
        const textNode = currentNode as Text;
        const parent = textNode.parentElement;
        if (parent && !shouldSkipElement(parent)) {
          const appliedLang = nodeAppliedLangRef.current.get(textNode);
          if (appliedLang !== language) {
            const currentVal = textNode.nodeValue || '';
            const storedOrig = originalTextMapRef.current.get(textNode);
            // If React updated this text node to fresh English text, refresh its stored original
            const baseOriginal =
              storedOrig && appliedLang && currentVal !== storedOrig ? storedOrig : currentVal;

            if (isTranslatableText(baseOriginal)) {
              if (!originalTextMapRef.current.has(textNode)) {
                originalTextMapRef.current.set(textNode, baseOriginal);
              }
              const leadingMatch = baseOriginal.match(/^\s*/);
              const trailingMatch = baseOriginal.match(/\s*$/);
              const leading = leadingMatch ? leadingMatch[0] : '';
              const trailing = trailingMatch ? trailingMatch[0] : '';
              const trimmed = baseOriginal.trim();

              const cached = getCachedClientTranslation(trimmed, language);
              if (cached !== null) {
                const nextVal = `${leading}${cached}${trailing}`;
                if (textNode.nodeValue !== nextVal) {
                  textNode.nodeValue = nextVal;
                }
                translatedNodesRef.current.add(textNode);
                nodeAppliedLangRef.current.set(textNode, language);
              } else if (!inFlightNodesRef.current.has(textNode)) {
                candidates.push({ node: textNode, original: trimmed, leading, trailing });
              }
            }
          }
        }
        currentNode = walker.nextNode();
      }

      // Limit per pass to keep UI snappy and avoid flooding server
      const capped = candidates.slice(0, 60);
      for (const item of capped) {
        inFlightNodesRef.current.add(item.node);
        void requestDynamicTranslation(item.original, language, 'ui')
          .then((translated) => {
            inFlightNodesRef.current.delete(item.node);
            if (cancelled || !item.node.isConnected) return;
            if (translated && translated.trim()) {
              const nextVal = `${item.leading}${translated.trim()}${item.trailing}`;
              if (item.node.nodeValue !== nextVal) {
                item.node.nodeValue = nextVal;
              }
              translatedNodesRef.current.add(item.node);
              nodeAppliedLangRef.current.set(item.node, language);
            }
          })
          .catch(() => {
            inFlightNodesRef.current.delete(item.node);
          });
      }
    };

    const scheduleScan = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(scanAndTranslate, 180);
    };

    // Initial scan after React finishes rendering static locale bundle
    scheduleScan();

    const observer = new MutationObserver(() => {
      scheduleScan();
    });

    const root = document.getElementById('root') || document.body;
    observer.observe(root, {
      childList: true,
      subtree: true,
    });

    return () => {
      cancelled = true;
      observer.disconnect();
      if (debounceTimer) clearTimeout(debounceTimer);
    };
  }, [active, language]);

  return null;
};
