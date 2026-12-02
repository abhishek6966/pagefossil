
  /* ------------------------------------------------------------------ *
   * PUBLIC API
   * ------------------------------------------------------------------ */
  root.PageFossil = {
    version: VERSION,
    defaults: DEFAULTS,
    run: run,
    open: openPanel,
    close: closePanel,
    cancel: cancel,
    finish: finishCapture,
    toZip: toZip,
    zipBase64: zipBase64,
    save: saveResult,
    util: { makeZip: makeZip, crc32: crc32, toCsv: toCsv, fieldsToCsv: fieldsToCsv, looksLikeAction: looksLikeAction },
  };

  // Opens the control panel. Set window.__PAGEFOSSIL_NO_UI = true before loading to use the API only.
  if (!root.__PAGEFOSSIL_NO_UI && typeof document !== 'undefined') {
    const p = openPanel();
    if (p && root.PAGEFOSSIL_CONFIG && root.PAGEFOSSIL_CONFIG.auto) p.start();
  }
})();
