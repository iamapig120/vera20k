export async function veraFetchPackageFile(path, revalidate) {
    const url = new URL(`../../${path}`, import.meta.url);
    const response = await fetch(url, revalidate ? {cache: 'no-cache'} : undefined);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return new Uint8Array(await response.arrayBuffer());
}