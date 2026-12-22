// Zips the Windows build, with its files at the root of the zip. In Node rather than PowerShell,
// so it also works when the build is made on Linux.
import AdmZip from "adm-zip";

const out = "../node-haxball-client-out";
const zip = new AdmZip();
zip.addLocalFolder(`${out}/win`);
zip.writeZip(`${out}/node-haxball-client-win.zip`);
console.log(`Created ${out}/node-haxball-client-win.zip`);
