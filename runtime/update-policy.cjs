function canAutoInstall({ platform, packaged, downloaded, enabled, windowVisible, idleSeconds, jobs, settingsWriting, quitting }) {
  return platform === 'win32' && packaged && downloaded && enabled && !windowVisible && idleSeconds >= 300 && !settingsWriting && !quitting && ![...jobs].some(job => job.busy || job.pending)
}
function autoCandidate(entry,current){
  const semver=require('semver')
  return !!current?.enabled && !current.locked && !current.web && !entry.web &&
    !!semver.valid(current.version) && !!semver.valid(entry.version) &&
    !semver.prerelease(entry.version) && semver.gt(entry.version,current.version)
}
function transfer(received,total,bytesPerSecond){
  const size=Math.max(0,Number(received)||0)
  const known=total>0 && size<=total
  return {received:size,total:known?total:0,percent:known?Math.floor(size/total*100):null,speed:Math.max(0,Math.round(bytesPerSecond||0))}
}
module.exports = { canAutoInstall, autoCandidate, transfer }
