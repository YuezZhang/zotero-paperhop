// Loaded in the reader's own window. Only send a signal, never a privileged
// callback or a PDF-supplied destination, across the iframe boundary.
(function (root) {
  "use strict";
  root.PaperHopNavigation = {
    observe(view) {
      if (!view || typeof view.navigate !== "function") throw Error("PDF navigation unavailable");
      let active = true, depth = 0;
      const undo = [];
      function watch(name, accept) {
        const original = view[name];
        if (typeof original !== "function") return;
        const descriptor = Object.getOwnPropertyDescriptor(view, name);
        function wrapped(...args) {
          if (active && !depth) {
            try {
              if (accept(...args)) {
                const win = view._iframeWindow;
                win.dispatchEvent(new win.Event("paperhop-before-jump"));
              }
            } catch (_) { /* navigation must also work during teardown */ }
          }
          depth++;
          try { return original.apply(this, args); }
          finally { depth--; }
        }
        view[name] = wrapped;
        undo.push(() => {
          if (view[name] !== wrapped) return;
          if (descriptor) Object.defineProperty(view, name, descriptor);
          else delete view[name];
        });
      }
      function detach() {
        active = false;
        for (const restore of undo.splice(0)) restore();
      }
      try {
        watch("navigate", (location, options) => !!location && !options?.skipHistory);
        // Search results use navigateToPosition directly. Selection scrolling
        // uses 'nearest', and read-aloud uses automatic visibility checks.
        watch("navigateToPosition", (position, options) => !!position && !options?.skipHistory
          && !options?.ifNeeded && options?.block !== "nearest" && options?.inline !== "nearest");
        watch("navigateToFirstPage", () => true);
        watch("navigateToLastPage", () => true);
      }
      catch (error) { detach(); throw error; }
      return detach;
    },
  };
})(globalThis);
