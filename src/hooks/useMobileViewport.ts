import { useEffect } from 'react';

/**
 * Synchronizes mobile soft-keyboard inset (`--kb-inset`) for sticky chat composers
 * and bottom modal sheets on iOS Safari / WebViews where `100dvh` does not shrink
 * when the on-screen keyboard appears. On browsers supporting
 * `interactive-widget=resizes-content`, viewport height already shrinks so `--kb-inset`
 * remains `0px`.
 */
export function useMobileViewport(): void {
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const root = document.documentElement;
    const vv = window.visualViewport;

    const updateInsets = () => {
      if (!vv) {
        root.style.setProperty('--kb-inset', '0px');
        return;
      }

      const rawOverlap = Math.round(
        window.innerHeight - (vv.height + vv.offsetTop)
      );
      // Ignore minor browser chrome animation jitter; treat > 80px as active soft keyboard
      const keyboardInset = rawOverlap > 80 ? rawOverlap : 0;
      root.style.setProperty('--kb-inset', `${keyboardInset}px`);
    };

    const handleFocusOut = () => {
      window.setTimeout(updateInsets, 60);
    };

    updateInsets();
    vv?.addEventListener('resize', updateInsets);
    vv?.addEventListener('scroll', updateInsets);
    window.addEventListener('resize', updateInsets);
    window.addEventListener('focusout', handleFocusOut);

    return () => {
      vv?.removeEventListener('resize', updateInsets);
      vv?.removeEventListener('scroll', updateInsets);
      window.removeEventListener('resize', updateInsets);
      window.removeEventListener('focusout', handleFocusOut);
      root.style.setProperty('--kb-inset', '0px');
    };
  }, []);
}
