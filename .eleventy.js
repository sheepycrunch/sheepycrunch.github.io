const { rm } = require('node:fs/promises');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');

module.exports = function (eleventyConfig) {
  const production = process.env.ELEVENTY_ENV === 'production' ||
    (!process.env.ELEVENTY_ENV && process.env.npm_lifecycle_event === 'build');

  // Site config
  const siteConfig = {
    title: "sheepycrunch",
    url: "https://sheepycrunch.github.io",
    author: {
      name: "sheepycrunch",
    },
    description: "sheepycrunch — 인디 웹 게임과 작은 실험들을 모아둔 개인 공간",
    ogImage: "/images/monitor.png",
    navigation: [
      { name: "app", url: "/app.html" },
      { name: "privacy", url: "/privacy.html" },
      { name: "terms", url: "/terms.html" },
    ],
  };

  // Add site data to global data
  eleventyConfig.addGlobalData("site", siteConfig);

  // Add passthrough copy
  eleventyConfig.addPassthroughCopy("src/images");
  eleventyConfig.addPassthroughCopy("src/favicon.ico");
  eleventyConfig.addPassthroughCopy("src/audio");
  eleventyConfig.addPassthroughCopy("src/fonts");

  if (!production) eleventyConfig.addPassthroughCopy("src/robots.txt");

  // Codes '=' … '~' (61–126) represent eleven glyphs with six run lengths
  // each. A decimal prefix adds groups of six. Neither digits nor the '/' grid
  // separator can occur in the codes, so only the visible grid needs decoding.
  const glyphs = '@ .:-%=+*#|';
  eleventyConfig.addFilter('scanGrid', ({ grid80, grid64 }) => {
    return [grid80, grid64].map((rows, i) => {
      if (rows.length !== (i ? 24 : 30) ||
          rows.some(row => row.length > (i ? 64 : 80) || /[^ .:=+*#%@-]/.test(row))) {
        throw new Error('Invalid ASCII grid size or glyph');
      }
      return rows.join('|').replace(/(.)\1*/g, run => {
        const n = run.length - 1;
        return (Math.floor(n / 6) || '') + String.fromCharCode(61 + glyphs.indexOf(run[0]) * 6 + n % 6);
      });
    }).join('/');
  });

  if (production) {
    const { minify } = require('html-minifier-terser');
    const output = resolve(__dirname, '_site');

    // Keep commented bot rules editable without serving them in production.
    const robots = readFileSync(resolve(__dirname, 'src/robots.txt'), 'utf8');
    eleventyConfig.addTemplate('robots.njk', robots.replace(/^(?:#.*)?\r?\n/gm, ''), {
      permalink: 'robots.txt',
      eleventyExcludeFromCollections: true,
    });

    // Never clean a watch, partial, dry-run or custom destination.
    eleventyConfig.on('eleventy.before', async ({ runMode, outputMode, directories, incremental }) => {
      if (runMode === 'build' && outputMode === 'fs' && !incremental &&
          resolve(directories.output) === output &&
          !process.argv.some(arg => /^--(?:dryrun|input|formats)(?:=|$)/.test(arg))) {
        await rm(output, { recursive: true, force: true });
      }
    });

    eleventyConfig.addTransform('minify', async (content, outputPath) => {
      if (outputPath?.endsWith('.xml')) return content.trim().replace(/>\s+</g, '><');
      if (!outputPath?.endsWith('.html')) return content;
      // html-minifier-terser reports embedded CSS/JS failures through log and
      // otherwise silently substitutes the input. Fail a production build instead.
      let failure;
      const html = await minify(content, {
        log(message) {
          if (!String(message).startsWith('minified in:')) failure = message;
        },
        collapseWhitespace: true,
        removeComments: true,
        removeAttributeQuotes: true,
        removeOptionalTags: true,
        removeRedundantAttributes: true,
        removeScriptTypeAttributes: true,
        removeStyleLinkTypeAttributes: true,
        useShortDoctype: true,
        minifyCSS: { level: 2 },
        minifyJS: { ecma: 2022, compress: { passes: 3 } },
      });
      if (failure) throw new Error(outputPath + ' — ' + failure);
      return html;
    });
  }

  return {
    templateFormats: ['md', 'njk', 'html'],
    htmlTemplateEngine: 'njk',
    dataTemplateEngine: 'njk',
    dir: { input: 'src', includes: '_includes', data: '_data', output: '_site' },
  };
};
