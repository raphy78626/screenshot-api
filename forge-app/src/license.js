// Pure Forge license helper — handles both backend (`isActive`) and bridge (`active`) shapes.

export function isPaidLicense(licenseInfo) {
  if (!licenseInfo || typeof licenseInfo !== 'object') return false;
  const active = licenseInfo.isActive === true || licenseInfo.active === true;
  if (!active) return false;
  if (typeof licenseInfo.type === 'string' && licenseInfo.type.toUpperCase() === 'FREE') {
    return false;
  }
  return true;
}
