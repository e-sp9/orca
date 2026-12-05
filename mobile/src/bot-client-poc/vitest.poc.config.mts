// Runs PodChat's tests (and any mobile test) with only mobile/'s dependencies installed: the
// shared desktop sources resolve their packages from mobile/node_modules, the same mapping
// mobile/tsconfig.json's `paths` gives the type checker. CI's full install does not need it.
import { fileURLToPath } from 'node:url'
import { defineConfig, mergeConfig } from 'vitest/config'
import base from '../../vitest.config.ts'

const mobileModules = fileURLToPath(new URL('../../node_modules/', import.meta.url))

export default mergeConfig(
  base,
  defineConfig({
    resolve: {
      alias: [
        { find: /^zod$/, replacement: `${mobileModules}zod` },
        { find: /^smol-toml$/, replacement: `${mobileModules}smol-toml` },
        { find: /^tweetnacl$/, replacement: `${mobileModules}tweetnacl` },
        { find: /^@noble\/hashes\/(.*)$/, replacement: `${mobileModules}@noble/hashes/$1` }
      ]
    }
  })
)
