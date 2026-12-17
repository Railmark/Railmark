import pkg from './package.json' with { type: 'json' }

export default {
  "name": "Railmark",
  "slug": "railmark",
  "identifier": "app.railmark.desktop",
  "version": pkg.version,
  "publisher": pkg.author,
  "devUrl": "http://127.0.0.1:3419",
  "devCommand": "npm run dev:web",
  "buildCommand": "npm run build:web",
  "frontendDist": "out",
  "bindings": "lib/mygo.ts",
  "out": "build",
  "macos": {
    "dmgTitle": "Railmark"
  }
}
