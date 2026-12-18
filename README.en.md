# PaperHop for Zotero

[简体中文](README.md) · Zotero 10.0.x · [MIT](LICENSE)

Keep a figure next to the paragraph you are reading. Follow a citation or a section link, then jump back to the exact spot you left.

## Install

Download the `.xpi` file from **Releases** or build it from source. In Zotero, open **Tools → Plugins**, choose **Install Plugin From File** from the gear menu, and select the file. Reopen your PDF and use the pointer tool.

PaperHop 0.4.7 retains the plugin ID and bookmark storage keys of the local Zotero 10 port of Figure Peek. Install it over the previous version to keep your bookmarks. The upstream plugin has a different ID. Enabling both may cause click conflicts.

## Reading a paper

- **Pin a figure or table.** Hover over a recognized reference such as `Fig.4` or `Table 1` to see a hand cursor. Click to open the panel. Scroll over the image to zoom, double-click to toggle between fit and 200%, and drag the title bar to move the panel. Press `Esc` to close it.
- **Check the original.** Choose **整页** for the full page if the crop misses details. Choose **原图** to navigate to the source.
- **Bookmark a passage.** Open **重点** at the bottom right. Choose **记录当前** to save the center of the viewport or **点选位置** to pick an exact spot. Click an entry to revisit it. Individual deletions are immediate. Clearing all bookmarks for the current PDF requires confirmation.
- **Retrace your steps.** After jumping to a section, citation, page or bookmark, click **返回原位置** to go back. Each view keeps the last 100 jumps. Scrolling and opening a figure panel do not add entries.

## Compatibility and privacy

The interface is in Chinese. Tested on Windows with Zotero 10.0.11. PaperHop uses internal reader APIs and supports manual updates. The manifest uses a placeholder update URL.

PaperHop recognizes Chinese and English references and some numbered equations and algorithms. Scans need a searchable text layer. Complex layouts and multi-page figures can produce incomplete crops.

Processing runs locally. Bookmarks and notes stay in your local Zotero profile and are not written to the PDF or synced with your library. Closing the view clears its jump history and keeps the bookmarks. External links and other attachments are outside that history.

## Build

Run these commands from the project root with Node.js 24 and Python 3. No third-party dependencies are required.

```sh
node --test "tests/*.test.cjs"
python scripts/build_xpi.py
```

The installable `.xpi` is generated in `dist/`. Attach that file to a GitHub Release.

## Credits

Based on [Figure Peek 0.2.6](https://github.com/williamjasmine211-netizen/zotero-figure-peek/tree/0345b67d7bd56b726965a9403fdb2d7c247b5128), distributed under the [MIT License](LICENSE). This fork adds Zotero 10 support, numbered bookmarks, jump history and improved cropping.
