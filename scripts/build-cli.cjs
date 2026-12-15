const build=require('esbuild').buildSync
build({entryPoints:['runtime/hd.cjs'],platform:'node',bundle:true,format:'cjs',target:'node24',outfile:'dist/runtime/hd.cjs',legalComments:'eof'})
