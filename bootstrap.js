/* global Zotero, Services, APP_SHUTDOWN */

var PaperHopInstance = null;
var PaperHopContext = null;

function install() {}

async function startup(data) {
  await Zotero.initializationPromise;

  const rawRoot = data.rootURI || data.resourceURI;
  let rootURI = typeof rawRoot === "string" ? rawRoot : rawRoot.spec;
  if (!rootURI.endsWith("/")) {
    rootURI += "/";
  }

  PaperHopContext = {
    Zotero,
    Services,
    rootURI,
    pluginID: data.id,
    setTimeout,
    clearTimeout,
  };
  PaperHopContext.globalThis = PaperHopContext;
  PaperHopContext._globalThis = PaperHopContext;

  Services.scriptloader.loadSubScript(`${rootURI}core.js`, PaperHopContext, "UTF-8");
  Services.scriptloader.loadSubScript(`${rootURI}bookmarks.js`, PaperHopContext, "UTF-8");
  Services.scriptloader.loadSubScript(`${rootURI}paperhop.js`, PaperHopContext, "UTF-8");

  try {
    PaperHopInstance = new PaperHopContext.PaperHopPlugin({
      Zotero,
      Services,
      pluginID: data.id,
      rootURI,
      core: PaperHopContext.PaperHopCore,
      Bookmarks: PaperHopContext.ReadingMarks,
    });
    await PaperHopInstance.start();
    Zotero.PaperHop = PaperHopInstance;
  }
  catch (error) {
    Zotero.logError(error);
    try {
      await PaperHopInstance?.shutdown();
    }
    catch (shutdownError) {
      Zotero.logError(shutdownError);
    }
    PaperHopInstance = null;
    PaperHopContext = null;
    throw error;
  }
}

async function shutdown(data, reason) {
  if (reason === APP_SHUTDOWN) {
    return;
  }
  try {
    await PaperHopInstance?.shutdown();
  }
  catch (error) {
    Zotero.logError(error);
  }
  if (Zotero.PaperHop === PaperHopInstance) {
    delete Zotero.PaperHop;
  }
  PaperHopInstance = null;
  PaperHopContext = null;
}

function uninstall() {}
