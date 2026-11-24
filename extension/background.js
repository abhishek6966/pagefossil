// PageFossil extension: one click injects the panel into the current tab.
// Only the tab you click on is touched (activeTab permission). Nothing is sent anywhere.

async function fossilize(tab) {
  if (!tab || !tab.id) return;
  try {
    // MAIN world so PageFossil can see the page exactly like you do (shadow DOM, framework state, same-origin iframes).
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['pagefossil.js'], world: 'MAIN' });
  } catch (err) {
    // chrome:// pages, the Web Store and PDF viewers cannot be scripted.
    chrome.action.setBadgeBackgroundColor({ tabId: tab.id, color: '#c0392b' });
    chrome.action.setBadgeText({ tabId: tab.id, text: '!' });
    chrome.action.setTitle({ tabId: tab.id, title: 'PageFossil cannot run on this page' });
    setTimeout(() => {
      chrome.action.setBadgeText({ tabId: tab.id, text: '' });
      chrome.action.setTitle({ tabId: tab.id, title: 'Fossilize this page' });
    }, 3000);
  }
}

chrome.action.onClicked.addListener(fossilize);
