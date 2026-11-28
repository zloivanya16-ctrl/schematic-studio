const fs = require('node:fs')
const path = require('node:path')
const esbuild = require('../node_modules/esbuild')

// Reuse the portable viewer's bundled artwork and model data. Start the desktop edition empty.
const root = path.resolve(__dirname, '..')
const portable = fs.readFileSync(path.join(root, 'Просмотрщик.html'), 'utf8')
const { outputFiles } = esbuild.buildSync({
  entryPoints: [path.join(root, 'app.js')], bundle: true, write: false,
  minify: true, format: 'iife', legalComments: 'inline'
})
const get = (pattern) => {
  const match = portable.match(pattern)
  if (!match) throw new Error('Не найдены ресурсы собранного HTML')
  return match[1]
}
const replacements = {
  '__VERSION__': require('./package.json').version,
  '__LICENSES__': get(/<pre>([\s\S]*?)<\/pre>/),
  '__ATLAS__': get(/id="atlas" type="application\/octet-stream">([^<]+)</),
  '__DATA__': get(/id="assets" type="application\/octet-stream">([^<]+)</),
  '__DEMO__': '{}',
  '__APP__': outputFiles[0].text.replace(/<\/script/gi, '<\\/script')
}
const template = fs.readFileSync(path.join(root, 'viewer.html'), 'utf8')
fs.writeFileSync(path.join(__dirname, 'index.html'), template.replace(/__(?:VERSION|LICENSES|ATLAS|DATA|DEMO|APP)__/g, key => replacements[key]))
require('node:child_process').execFileSync(process.execPath, [
  path.join(root, 'check-textures.mjs'), path.join(__dirname, 'index.html')
], { stdio: 'inherit' })
