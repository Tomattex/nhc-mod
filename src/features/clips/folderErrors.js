// What the error codes of folderBrowser.js mean, for the player.
import { t } from "../../i18n/index.js";

export function folderError(code) {
  switch (code) {
    case "notAbsolute": return t("Write the whole path of the folder.");
    case "notFolder": return t("That is a file, not a folder.");
    case "notFound": return t("That folder does not exist.");
    case "notWritable": return t("Clips can't be saved there: no permission to write in that folder.");
    case "unreadable": return t("That folder can't be opened.");
    case "badName": return t("That name can't be used for a folder.");
    case "exists": return t("There is already a folder with that name.");
    default: return t("Something went wrong with that folder.");
  }
}
