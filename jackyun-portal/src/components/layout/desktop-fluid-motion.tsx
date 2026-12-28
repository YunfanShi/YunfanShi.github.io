'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';

const EASE_OUT = 'cubic-bezier(0.21, 0.75, 0.21, 1)';
const EASE_SPRING = 'cubic-bezier(0.34, 1.38, 0.64, 1)';
const EASE_APPLE = 'cubic-bezier(0.22, 1, 0.36, 1)';

function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

function spawnCheckSparks(el: HTMLElement) {
  if (prefersReducedMotion()) return;
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) return;
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  el.classList.remove('jy-check-pop');
  void el.offsetWidth;
  el.classList.add('jy-check-pop');

  for (let i = 0; i < 8; i++) {
    const angle = (i * Math.PI) / 4;
    const dist = 20 + (i % 2) * 7;
    const dot = document.createElement('span');
    dot.className = 'jy-spark-dot';
    dot.style.left = `${cx - 2.5}px`;
    dot.style.top = `${cy - 2.5}px`;
    dot.style.setProperty('--tx', `${Math.round(Math.cos(angle) * dist)}px`);
    dot.style.setProperty('--ty', `${Math.round(Math.sin(angle) * dist)}px`);
    document.body.appendChild(dot);
    window.setTimeout(() => dot.remove(), 440);
  }
}

function animateKpiNumber(el: HTMLElement) {
  if (el.dataset.jyCounted === '1') return;
  const raw = (el.textContent || '').trim();
  if (!/^\d{1,6}$/.test(raw)) return;
  const target = Number(raw);
  if (!Number.isFinite(target) || target <= 0) return;
  el.dataset.jyCounted = '1';
  const start = performance.now();
  const duration = 480;
  const step = (now: number) => {
    if (!el.isConnected) return;
    const p = Math.min(1, (now - start) / duration);
    const eased = 1 - Math.pow(1 - p, 3);
    const val = Math.round(target * eased);
    if (el.textContent !== String(val)) el.textContent = String(val);
    if (p < 1) window.requestAnimationFrame(step);
  };
  window.requestAnimationFrame(step);
}

export default function DesktopFluidMotion() {
  const pathname = usePathname();

  // 1. Staggered GPU-composited card entrance + KPI count-up + Progress bar growth on route navigation
  useEffect(() => {
    if (prefersReducedMotion() || document.hidden) return;
    const raf = window.requestAnimationFrame(() => {
      const main = document.querySelector<HTMLElement>('[data-portal-main]') || document.querySelector('main');
      if (!main) return;

      // 1a. Cards stagger in
      const targets = Array.from(
        main.querySelectorAll<HTMLElement>(':scope > div > section, :scope > section, .rounded-2xl, .rounded-3xl'),
      ).slice(0, 12);
      targets.forEach((el, idx) => {
        if (el.getBoundingClientRect().top > window.innerHeight * 1.15) return;
        try {
          el.animate(
            [
              { opacity: 0.25, transform: 'translate3d(0, 8px, 0)' },
              { opacity: 1, transform: 'translate3d(0, 0, 0)' },
            ],
            {
              duration: 280,
              delay: Math.min(idx * 26, 180),
              easing: EASE_OUT,
              fill: 'backwards',
            },
          );
        } catch {
          /* ignore */
        }
      });

      // 1b. KPI count-up for clean integer metrics
      window.setTimeout(() => {
        if (prefersReducedMotion()) return;
        const kpis = main.querySelectorAll<HTMLElement>(
          '[data-jy-count], .text-2xl.font-semibold, .text-3xl.font-semibold, .text-lg.font-semibold.tabular-nums',
        );
        kpis.forEach((el) => {
          if (el.children.length === 0) animateKpiNumber(el);
        });

        // 1c. Progress bars smoothly grow from left
        const bars = main.querySelectorAll<HTMLElement>('.rounded-full > .rounded-full[style*="width"]');
        bars.forEach((bar, i) => {
          if (bar.dataset.jyBarAnimated === '1') return;
          bar.dataset.jyBarAnimated = '1';
          try {
            bar.animate(
              [
                { transform: 'scaleX(0)', transformOrigin: 'left center' },
                { transform: 'scaleX(1)', transformOrigin: 'left center' },
              ],
              { duration: 520, delay: Math.min(i * 45, 220), easing: EASE_APPLE, fill: 'backwards' },
            );
          } catch {
            /* ignore */
          }
        });
      }, 90);
    });
    return () => window.cancelAnimationFrame(raf);
  }, [pathname]);

  // 2. Liquid Elastic Sidebar Nav Indicator + Horizontal [role="tablist"] Sliding Pill
  useEffect(() => {
    if (prefersReducedMotion()) return;
    const cleanups: Array<() => void> = [];

    // 2a. Left Sidebar
    const nav = document.querySelector<HTMLElement>('aside#portal-navigation nav, aside#portal-navigation');
    if (nav) {
      let pill = nav.querySelector<HTMLElement>(':scope > .jy-nav-liquid-pill');
      if (!pill) {
        if (getComputedStyle(nav).position === 'static') nav.style.position = 'relative';
        pill = document.createElement('i');
        pill.className = 'jy-nav-liquid-pill';
        pill.setAttribute('aria-hidden', 'true');
        nav.prepend(pill);
      }
      const moveTo = (target: HTMLElement | null, floating: boolean) => {
        if (!pill || !target) {
          if (pill) pill.style.opacity = '0';
          return;
        }
        const navRect = nav.getBoundingClientRect();
        const tRect = target.getBoundingClientRect();
        const top = tRect.top - navRect.top + nav.scrollTop;
        const left = tRect.left - navRect.left + nav.scrollLeft;
        pill.style.opacity = floating ? '0.68' : '1';
        pill.style.width = `${tRect.width}px`;
        pill.style.height = `${tRect.height}px`;
        pill.style.transform = `translate3d(${left}px, ${top}px, 0)`;
      };
      const getActiveLink = () =>
        nav.querySelector<HTMLElement>('a[aria-current="page"], a.active, a[data-active="true"]') ||
        Array.from(nav.querySelectorAll<HTMLAnchorElement>('a[href]')).find((a) => {
          try {
            return new URL(a.href).pathname === pathname;
          } catch {
            return false;
          }
        }) ||
        null;

      const initTimer = window.setTimeout(() => moveTo(getActiveLink(), false), 60);
      const onPointerOver = (e: Event) => {
        const link = (e.target as HTMLElement | null)?.closest<HTMLElement>('a[href]');
        if (link && nav.contains(link)) moveTo(link, link !== getActiveLink());
      };
      const onReset = () => moveTo(getActiveLink(), false);
      nav.addEventListener('pointerover', onPointerOver);
      nav.addEventListener('pointerleave', onReset);
      window.addEventListener('resize', onReset);
      cleanups.push(() => {
        window.clearTimeout(initTimer);
        nav.removeEventListener('pointerover', onPointerOver);
        nav.removeEventListener('pointerleave', onReset);
        window.removeEventListener('resize', onReset);
      });
    }

    // 2b. Horizontal [role="tablist"] liquid sliding pill
    const syncTabLists = () => {
      document.querySelectorAll<HTMLElement>('[role="tablist"]').forEach((list) => {
        if (getComputedStyle(list).position === 'static') list.style.position = 'relative';
        let pill = list.querySelector<HTMLElement>(':scope > .jy-tab-liquid-pill');
        if (!pill) {
          pill = document.createElement('i');
          pill.className = 'jy-tab-liquid-pill';
          pill.setAttribute('aria-hidden', 'true');
          list.prepend(pill);
        }
        const activeTab = list.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
        if (!activeTab) {
          pill.style.opacity = '0';
          return;
        }
        const lRect = list.getBoundingClientRect();
        const tRect = activeTab.getBoundingClientRect();
        if (tRect.width <= 0) return;
        pill.style.opacity = '1';
        pill.style.width = `${tRect.width}px`;
        pill.style.height = `${tRect.height}px`;
        pill.style.transform = `translate3d(${tRect.left - lRect.left + list.scrollLeft}px, ${tRect.top - lRect.top + list.scrollTop}px, 0)`;
      });
    };
    const tabTimer = window.setTimeout(syncTabLists, 120);
    const onTabClick = () => window.setTimeout(syncTabLists, 30);
    document.addEventListener('click', onTabClick, true);
    window.addEventListener('resize', syncTabLists);
    cleanups.push(() => {
      window.clearTimeout(tabTimer);
      document.removeEventListener('click', onTabClick, true);
      window.removeEventListener('resize', syncTabLists);
    });

    return () => cleanups.forEach((fn) => fn());
  }, [pathname]);

  // 3. Global Task-Check Sparks + Tactile Tap Ripple + Anchor-Origin Dialog Pop + CUE Flip/Slide
  useEffect(() => {
    let lastClickX = window.innerWidth / 2;
    let lastClickY = window.innerHeight / 2;

    const onChange = (e: Event) => {
      const input = e.target as HTMLInputElement | null;
      if (input && input.tagName === 'INPUT' && input.type === 'checkbox' && input.checked) {
        spawnCheckSparks(input);
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      lastClickX = e.clientX;
      lastClickY = e.clientY;
      if (prefersReducedMotion()) return;
      const target = (e.target as HTMLElement | null)?.closest<HTMLElement>(
        'button:not(:disabled), [role="tab"], [data-task-check]',
      );
      if (!target) return;

      if (target.hasAttribute('data-task-check') || target.getAttribute('aria-pressed') === 'false') {
        const label = (target.getAttribute('aria-label') || target.textContent || '').toLowerCase();
        if (target.hasAttribute('data-task-check') || /完成|done|check|勾选/.test(label)) {
          spawnCheckSparks(target);
        }
      }

      const rect = target.getBoundingClientRect();
      if (rect.width < 22 || rect.height < 22 || rect.width > 560) return;
      const computed = getComputedStyle(target);
      if (computed.overflow === 'visible') return;
      if (computed.position === 'static') target.style.position = 'relative';

      const ripple = document.createElement('i');
      ripple.className = 'jy-tap-ripple';
      ripple.style.left = `${e.clientX - rect.left}px`;
      ripple.style.top = `${e.clientY - rect.top}px`;
      target.appendChild(ripple);
      try {
        const anim = ripple.animate(
          [
            { transform: 'translate(-50%, -50%) scale(0.2)', opacity: 0.24 },
            { transform: 'translate(-50%, -50%) scale(2.8)', opacity: 0 },
          ],
          { duration: 400, easing: EASE_SPRING },
        );
        anim.onfinish = () => ripple.remove();
      } catch {
        window.setTimeout(() => ripple.remove(), 420);
      }
    };

    // Anchor-origin modal/dialog entrance + CUE study card reveal 3D micro-flip
    const mo = new MutationObserver((mutations) => {
      if (prefersReducedMotion() || document.hidden) return;
      for (const m of mutations) {
        for (const node of Array.from(m.addedNodes)) {
          if (!(node instanceof HTMLElement)) continue;
          // Dialog / Modal anchor-origin expand
          const dialog =
            node.matches?.('[role="dialog"], dialog[open]')
              ? node
              : node.querySelector?.<HTMLElement>('[role="dialog"], dialog[open]');
          if (dialog && dialog.dataset.jyDialogAnimated !== '1') {
            dialog.dataset.jyDialogAnimated = '1';
            const r = dialog.getBoundingClientRect();
            const ox = r.width > 0 ? Math.max(0, Math.min(100, ((lastClickX - r.left) / r.width) * 100)) : 50;
            const oy = r.height > 0 ? Math.max(0, Math.min(100, ((lastClickY - r.top) / r.height) * 100)) : 50;
            try {
              dialog.animate(
                [
                  { opacity: 0, transform: 'scale3d(0.93, 0.93, 1) translate3d(0, 6px, 0)', transformOrigin: `${ox}% ${oy}%` },
                  { opacity: 1, transform: 'scale3d(1, 1, 1) translate3d(0, 0, 0)', transformOrigin: `${ox}% ${oy}%` },
                ],
                { duration: 240, easing: EASE_APPLE },
              );
            } catch {
              /* ignore */
            }
          }

          // CUE card flip/reveal micro-perspective
          if (node.closest?.('[data-cue-study-stage]') && node.textContent && node.textContent.trim().length > 8) {
            try {
              node.animate(
                [
                  { opacity: 0.18, transform: 'perspective(900px) rotateX(-5deg) translate3d(0, 8px, 0)' },
                  { opacity: 1, transform: 'perspective(900px) rotateX(0deg) translate3d(0, 0, 0)' },
                ],
                { duration: 260, easing: EASE_APPLE },
              );
            } catch {
              /* ignore */
            }
          }
        }
      }
    });
    mo.observe(document.body, { childList: true, subtree: true });

    document.addEventListener('change', onChange, true);
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      mo.disconnect();
      document.removeEventListener('change', onChange, true);
      document.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, []);

  return null;
}
