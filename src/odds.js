'use strict';
// Everything is added up in log-odds: 0.1 is about 2.5 points of win chance.

const logit = (p) => Math.log(p / (1 - p));
const sigmoid = (x) => 1 / (1 + Math.exp(-x));
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x));

/** Win rate of a record that starts out with `k` expected games. */
const shrink = (w, n, mean, k) => (w + mean * k) / (n + k);

module.exports = { logit, sigmoid, clamp, shrink };
