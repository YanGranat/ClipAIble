let installationKey;

export async function getInstallationKey(create = false) {
  if (create) {
    installationKey ??= crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  if (!installationKey) throw new Error('Installation key is unavailable');
  return installationKey;
}
