const { rm } = require('node:fs/promises');
const { readFileSync } = require('node:fs');
const { createHash } = require('node:crypto');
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
      { name: "writing", url: "/writing.html" },
      { name: "gallery", url: "/gallery.html" },
      { name: "playground", url: "/playground.html" },
      { name: "licenses", url: "/licenses.html" },
    ],
  };

  // Add site data to global data
  eleventyConfig.addGlobalData("site", siteConfig);
  eleventyConfig.addGlobalData(
    "audioHash",
    createHash("sha256").update(readFileSync(resolve(__dirname, "src/audio/zako.m4a"))).digest("hex").slice(0, 10),
  );
  eleventyConfig.addGlobalData(
    "sfxHash",
    createHash("sha256").update(readFileSync(resolve(__dirname, "src/audio/sfx.m4a"))).digest("hex").slice(0, 10),
  );

  // Add passthrough copy
  eleventyConfig.addPassthroughCopy("src/images");
  eleventyConfig.addPassthroughCopy("src/favicon.ico");
  eleventyConfig.addPassthroughCopy("src/audio");
  eleventyConfig.addPassthroughCopy("src/fonts");
  eleventyConfig.addPassthroughCopy("src/wasm");

  if (!production) eleventyConfig.addPassthroughCopy("src/robots.txt");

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
