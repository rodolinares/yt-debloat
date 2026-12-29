'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const fixtures = __dirname;
const read = (name) => fs.readFileSync(path.join(fixtures, name), 'utf8');

exports.cardData = JSON.parse(read('card-data.json'));
exports.html = (surface) => read(`cards-${surface}.html`);
exports.openPage = (surface, options) => new JSDOM(exports.html(surface), { url: 'https://www.youtube.com/', ...options }).window;

// The fixtures keep only the channel, so the video ID is added where the reader has to look for it.
exports.ownData = (videoId, channel) => ({ anyKey: [{ videoId }], ...structuredClone(channel) });
