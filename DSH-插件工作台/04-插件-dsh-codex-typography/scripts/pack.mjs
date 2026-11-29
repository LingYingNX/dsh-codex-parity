import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { packPlugin } from '../../../scripts/pack-plugin.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
await packPlugin(root, (manifest) => `${manifest.name}-${manifest.version}.tgz`)
