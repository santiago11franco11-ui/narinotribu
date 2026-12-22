import { useEffect } from 'react';

/**
 * Activates uniform scroll-reveal entrance animations and mobile viewport-focus
 * elevation across cards marked with `.tribu-reveal` / `.tilt-card`.
 *
 * - On both desktop and mobile, cards smoothly glide into view as they enter
 *   the viewport (respecting `prefers-reduced-motion`).
 * - On touch / coarse-pointer screens (where hover does not exist), the card
 *   closest to the center of the viewport receives `data-mobile-focus="true"`,
 *   triggering the same gentle golden border highlight and subtle image zoom
 *   that desktop users experience on hover.
 */
export function useMobileCardMotion(depKey?: string | number) {
  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return;

    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const revealEls = Array.from(document.querySelectorAll<HTMLElement>('.tribu-reveal'));

    let revealObserver: IntersectionObserver | null = null;
    if (prefersReduced || typeof IntersectionObserver === 'undefined') {
      revealEls.forEach((el) => el.setAttribute('data-visible', 'true'));
    } else {
      revealObserver = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (entry.isIntersecting) {
              entry.target.setAttribute('data-visible', 'true');
              revealObserver?.unobserve(entry.target);
            }
          }
        },
        { rootMargin: '0px 0px -6% 0px', threshold: 0.06 }
      );

      revealEls.forEach((el) => {
        const rect = el.getBoundingClientRect();
        if (rect.top < window.innerHeight * 0.96) {
          el.setAttribute('data-visible', 'true');
        } else {
          revealObserver?.observe(el);
        }
      });
    }

    // Mobile center-of-viewport focus highlight for `.tilt-card` elements
    let rafId = 0;
    const updateMobileFocus = () => {
      rafId = 0;
      const isTouchOrNarrow =
        window.matchMedia('(hover: none)').matches || window.innerWidth < 768;
      const cards = Array.from(document.querySelectorAll<HTMLElement>('.tilt-card'));
      if (!isTouchOrNarrow || prefersReduced || cards.length === 0) {
        cards.forEach((c) => c.removeAttribute('data-mobile-focus'));
        return;
      }

      const viewportCenter = window.innerHeight * 0.48;
      let bestCard: HTMLElement | null = null;
      let bestDist = Infinity;

      for (const card of cards) {
        const rect = card.getBoundingClientRect();
        if (rect.bottom < 80 || rect.top > window.innerHeight - 60) {
          card.removeAttribute('data-mobile-focus');
          continue;
        }
        const cardCenter = rect.top + rect.height * 0.5;
        const dist = Math.abs(cardCenter - viewportCenter);
        if (dist < bestDist) {
          bestDist = dist;
          bestCard = card;
        }
      }

      for (const card of cards) {
        if (card === bestCard && bestDist < window.innerHeight * 0.36) {
          card.setAttribute('data-mobile-focus', 'true');
        } else {
          card.removeAttribute('data-mobile-focus');
        }
      }
    };

    const scheduleFocusUpdate = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(updateMobileFocus);
    };

    updateMobileFocus();
    window.addEventListener('scroll', scheduleFocusUpdate, { passive: true });
    window.addEventListener('resize', scheduleFocusUpdate, { passive: true });

    return () => {
      revealObserver?.disconnect();
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', scheduleFocusUpdate);
      window.removeEventListener('resize', scheduleFocusUpdate);
    };
  }, [depKey]);
}
