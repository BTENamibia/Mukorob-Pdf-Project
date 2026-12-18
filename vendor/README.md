# Bundled PDF libraries

Mukorob PDF includes unmodified browser distributions from the pinned npm dependencies:

- PDF.js 3.11.174 (`pdfjs-dist`): `pdf.min.js`, `pdf.worker.min.js`. Apache 2.0 license in `pdfjs-LICENSE.txt`.
- pdf-lib 1.17.1 (`pdf-lib`): `pdf-lib.min.js`. MIT license in `pdf-lib-LICENSE.md`.

Files are served from the same site and included in the offline application cache. To refresh them, copy the matching browser builds from the versions in `package-lock.json`, retain the licenses, and run the browser/document tests.

Mukorob PDF is developed by Bradz Trading Enterprises CC.

## Supabase browser client

This self-contained ES module pins @supabase/supabase-js 2.120.1. The browser never loads client code from a CDN. See `supabase-LICENSE.txt` for the bundled licenses. Rebuild from the repository root with a disposable build directory and Node 24.

```sh
build=$(mktemp -d)
npm install --prefix "$build" --ignore-scripts --no-audit --no-fund --save-exact @supabase/supabase-js@2.120.1 esbuild@0.28.2
"$build/node_modules/.bin/esbuild" "$build/node_modules/@supabase/supabase-js/dist/index.mjs" --bundle --minify --platform=browser --format=esm --target=es2020 --supported:template-literal=false --outfile=vendor/supabase.min.mjs
sha256sum vendor/supabase.min.mjs
```

Compare the SHA-256 digest with `9798d93797108fb10bec0b8c41582cab8dedd50c60df383d9b49dfa4440c10be`. Review transitive versions and licenses before replacing a build if the digest differs.

## English OCR

The files in `ocr/` come from tesseract.js 6.0.1, tesseract.js-core 6.0.0 and @tesseract.js-data/eng 1.0.0. The model uses the 4.0.0_best_int English data from tessdata. The engine and data are distributed under Apache 2.0. See `ocr/LICENSE.txt` and the included third-party notices. The tests compare all four files with the locked npm packages. These files are served on demand, outside the startup cache.
