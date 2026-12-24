#!/bin/zsh
cd "${0:A:h}"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
(sleep 1; open http://127.0.0.1:4321; open -a TextEdit .data/access.env) &
node server.js
