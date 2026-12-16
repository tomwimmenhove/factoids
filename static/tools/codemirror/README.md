Rebuilding static/js/vendor/codemirror.js (only needed to upgrade CodeMirror or export more of it):

    cd tools/codemirror
    npm install
    npx esbuild codemirror-entry.js --bundle --minify --format=esm --target=es2020 \
        --legal-comments=none --outfile=../../static/js/vendor/codemirror.js

This folder is not served; it does not need to be deployed.
