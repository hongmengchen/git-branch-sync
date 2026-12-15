// A dry run can exit successfully even when npm failed to authenticate.
// Pin the CLI in release.yml and require its positive exchange signal.
// Never print verbose CLI output or read credentials.
const {spawnSync}=require('node:child_process')
const {mkdtempSync,writeFileSync}=require('node:fs')
const {join}=require('node:path')
const {tmpdir}=require('node:os')
const assert=require('node:assert/strict')
const names={
  'harness-desk':['harness-desk','hd-sdk','create-hd-plugin'],
  'harness-sessions':['harness-sessions'],
  'git-branch-manager':['git-branch-manager'],
  'skill-stats':['skill-stats']
}

function inspect(run){
  return run.status===0 && /oidc Successfully retrieved and set token/.test(run.stderr)
    && /\(dry-run\)/.test(run.stderr)
}

function check(env){
  const repo=env.GITHUB_REPOSITORY
  const id=repo.split('/')[1]
  assert(Object.hasOwn(names,id) && repo==='hongmengchen/'+id)
  assert.equal(env.GITHUB_WORKFLOW_REF,repo+'/.github/workflows/release.yml@refs/heads/main')
  assert.equal(env.GITHUB_EVENT_NAME,'workflow_dispatch')
  assert.equal(env.GITHUB_REF,'refs/heads/main')
  assert.equal(env.RUNNER_ENVIRONMENT,'github-hosted')
  assert.equal(spawnSync('npm',['--version'],{encoding:'utf8'}).stdout.trim(),'11.21.3')
  let failed=false
  for(const name of names[id]){
    const scoped='@hongmengchen/'+name
    const cwd=mkdtempSync(join(tmpdir(),'npm-oidc-'))
    const manifest={name:scoped,version:'0.0.0-oidc-check',license:'MIT',
      repository:{type:'git',url:'git+https://github.com/'+repo+'.git'}}
    writeFileSync(join(cwd,'package.json'),JSON.stringify(manifest))
    const run=spawnSync('npm',['publish','--dry-run','--ignore-scripts','--access=public',
      '--tag=oidc-check','--registry=https://registry.npmjs.org/','--logs-max=0','--loglevel=verbose'],
      {cwd,encoding:'utf8',timeout:90000,env:{...env,NPM_CONFIG_DRY_RUN:'true',NPM_CONFIG_USERCONFIG:'/dev/null'}})
    if(inspect(run))console.log(scoped,'OIDC exchange verified, dry run only')
    else {
      failed=true
      console.error(scoped,'OIDC dry run could not confirm access. Check npm Trusted Publisher, repository and release.yml.')
    }
  }
  if(failed)process.exitCode=1
}
if(require.main===module)check(process.env)
module.exports={names,inspect,check}
