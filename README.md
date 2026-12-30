# HAR Analyser

Find slow, failed, oversized and repeated requests in a HAR network recording.

Everything runs in your browser. Files are never uploaded.

## Use it

```bash
npm install
npm run dev      # then drop a file on the page, or click "Sample"
npm test
npm run build
```

## What to open

A `.har` file exported from Chrome, Edge or Firefox dev tools, or from a proxy such as Charles or Proxyman.

## What it shows

- Requests on a timeline, split into server wait and everything else
- Slow (over 1 s), large (over 500 KiB), failed, uncompressed and repeated requests
- Download size and slowest request per host
- A cleaned copy to share: bodies, cookies, query values and unknown headers are left out or hidden. Host names and most
  paths are kept, so check it before you share it.

## Analytics

Production builds can use Google Analytics 4 (`VITE_GA_ID` in `.env.production`; leave it empty to turn it off). It loads
only after a visitor accepts, and never receives file names or contents.

## Deploy

`npm run deploy` builds the site and pushes it to the `gh-pages` branch.

Feedback: [talha5189s@gmail.com](mailto:talha5189s@gmail.com)

## Licence

[MIT](LICENSE)
