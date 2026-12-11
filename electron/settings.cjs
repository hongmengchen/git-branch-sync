function migrateSettings(settings) {
  if (Array.isArray(settings.repos)) return { repos: settings.repos }
  return { repos: settings.path && settings.branch ? [{ path: settings.path, branch: settings.branch, minutes: settings.minutes || 15 }] : [] }
}
module.exports = { migrateSettings }
