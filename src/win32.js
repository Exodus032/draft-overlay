'use strict';
// Finds the League client window so the overlay can sit next to it.

const koffi = require('koffi');

const user32 = koffi.load('user32.dll');
const RECT = koffi.struct('RECT', { left: 'long', top: 'long', right: 'long', bottom: 'long' });
const FindWindowW = user32.func('intptr_t __stdcall FindWindowW(str16 cls, str16 title)');
const GetForegroundWindow = user32.func('intptr_t __stdcall GetForegroundWindow()');
const IsIconic = user32.func('bool __stdcall IsIconic(intptr_t hwnd)');
const IsWindowVisible = user32.func('bool __stdcall IsWindowVisible(intptr_t hwnd)');
const GetWindowRect = user32.func('GetWindowRect', 'bool', ['intptr_t', koffi.out(koffi.pointer(RECT))]);

function rectOf(hwnd) {
  const r = {};
  if (!GetWindowRect(hwnd, r)) return null;
  return { x: r.left, y: r.top, width: r.right - r.left, height: r.bottom - r.top };
}

/** The client's rectangle in physical pixels, null while it is closed or minimised. */
function clientWindow() {
  const hwnd = FindWindowW('RCLIENT', 'League of Legends');
  if (!hwnd || IsIconic(hwnd) || !IsWindowVisible(hwnd)) return null;
  return { hwnd, rect: rectOf(hwnd) };
}

function foregroundWindow() {
  const hwnd = GetForegroundWindow();
  return hwnd ? { hwnd, rect: rectOf(hwnd) } : null;
}

module.exports = { clientWindow, foregroundWindow };
