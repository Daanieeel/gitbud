import * as React from "react";

let open = 0;

/// Marks the document while a modal with an overlay that covers the window is mounted: the
/// stylesheet (`html[data-modal-overlay] body`) then keeps the body at `pointer-events: auto`.
///
/// A modal makes Radix set `pointer-events: none` on the body, which every element inherits,
/// so each open and each close restyled the whole page: tens of milliseconds on a long list,
/// right when the open animation starts. The overlay already stops clicks, hovers and wheel
/// moves reaching the page, so nothing is lost.
///
/// The mark is set in a layout effect, before Radix touches the body in its own effect, and
/// taken off after it again: if it went first, the body would be `none` for a moment.
export function useModalOverlay() {
  React.useLayoutEffect(() => {
    open += 1;
    document.documentElement.setAttribute("data-modal-overlay", "");
    return () => {
      setTimeout(() => {
        open -= 1;
        if (open === 0) document.documentElement.removeAttribute("data-modal-overlay");
      }, 0);
    };
  }, []);
}
