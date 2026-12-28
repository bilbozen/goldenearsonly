Builds of two open source libraries. Each contains a decoder or encoder compiled to WebAssembly.

| File | Package | Wrapper | Codec inside |
| --- | --- | --- | --- |
| `WasmMediaEncoder.min.js`, `lame.wasm` | [wasm-media-encoders](https://github.com/arseneyr/wasm-media-encoders) 0.7.0 | MIT | [LAME](https://lame.sourceforge.io), LGPL |
| `mpg123-decoder.min.js` | [mpg123-decoder](https://github.com/eshaz/wasm-audio-decoders) 1.0.3 | MIT | [mpg123](https://www.mpg123.de), LGPL 2.1 |

The only change is the source map line, removed from `mpg123-decoder.min.js`.
