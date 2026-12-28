// The app's words, in the language of whoever is reading them.
//
// English is written where it is used, `t("New entry")`, and is the key to its
// French here. The keys are the type of what `t` accepts, so a phrase nobody
// has translated does not compile. The few sentences Rust writes are in both
// languages where they are written; see `lang.rs`.
//
// The language is settled once, as this module loads, because phrases are used
// in constants all over the app. Changing it reloads the page.

import { invoke } from "@tauri-apps/api/core";

export type Language = "en" | "fr";
export type LanguageChoice = "system" | Language;

const LANGUAGE_KEY = "lazuli.language";

export function languageChoice(): LanguageChoice {
  const saved = localStorage.getItem(LANGUAGE_KEY);
  return saved === "en" || saved === "fr" ? saved : "system";
}

function resolve(choice: LanguageChoice): Language {
  if (choice !== "system") return choice;
  return navigator.language.toLowerCase().startsWith("fr") ? "fr" : "en";
}

export const language: Language = resolve(languageChoice());
document.documentElement.lang = language;
void invoke("set_language", { french: language === "fr" });

export function setLanguage(choice: LanguageChoice): void {
  if (choice === languageChoice()) return;
  localStorage.setItem(LANGUAGE_KEY, choice);
  if (resolve(choice) !== language) location.reload();
}

/** `phrase` in the current language, with each `{name}` filled in. */
export function t(
  phrase: keyof typeof FRENCH,
  values: Record<string, string | number> = {},
): string {
  const words = language === "fr" ? unbroken(FRENCH[phrase]) : phrase;
  return words.replace(/\{(\w+)\}/g, (whole, name: string) =>
    name in values ? String(values[name]) : whole,
  );
}

/** The spaces French puts inside guillemets and before `:;!?` never end a line. */
const unbroken = (french: string): string =>
  french.replace(/ (?=[:;!?»])/g, "\u00a0").replace(/« /g, "«\u00a0");

const FRENCH = {
  // The launch screen
  "New project…": "Nouveau projet…",
  "Add project…": "Ajouter un projet…",
  "Appearance…": "Apparence…",
  "New tab": "Nouvel onglet",
  "Tab name": "Nom de l’onglet",
  Projects: "Projets",
  "Nothing opened yet.": "Rien d’ouvert pour l’instant.",
  "Nothing filed here yet. Drag a project onto this tab.":
    "Rien de rangé ici pour l’instant. Glissez un projet sur cet onglet.",
  Rename: "Renommer",
  Delete: "Supprimer",
  Forget: "Oublier",
  "Open in Explorer": "Ouvrir dans l’Explorateur",
  "Removes the tab. Its projects will be moved to the first tab":
    "Supprime l’onglet. Ses projets iront dans le premier onglet",
  "Removes it from this list. The folder stays where it is.":
    "Le retire de cette liste. Le dossier reste où il est.",
  "Moves the whole project folder into the trash, where it stays for thirty days.":
    "Met tout le dossier du projet à la corbeille, où il reste trente jours.",
  "Add a Lazuli project": "Ajouter un projet Lazuli",
  "Could not read the project list": "Impossible de lire la liste des projets",
  "Could not move that tab": "Impossible de déplacer cet onglet",
  "Could not rename that tab": "Impossible de renommer cet onglet",
  "Could not add that tab": "Impossible d’ajouter cet onglet",
  "Could not move that project": "Impossible de déplacer ce projet",
  "Could not open that folder": "Impossible d’ouvrir ce dossier",
  "Could not add that folder": "Impossible d’ajouter ce dossier",
  "Could not delete {name}": "Impossible de supprimer {name}",
  "Could not forget {name}": "Impossible d’oublier {name}",
  "Deleted {name}": "« {name} » supprimé",
  "Deleted the {name} tab": "Onglet « {name} » supprimé",
  "Forgot {name}": "« {name} » oublié",

  // Asking for the phone's storage
  "Where your projects live": "Où vivent vos projets",
  "Lazuli keeps each project as a plain folder in Documents/Lazuli, where you can browse it, back it up, or sync it with your computer.":
    "Lazuli garde chaque projet dans un simple dossier de Documents/Lazuli, que vous pouvez parcourir, sauvegarder ou synchroniser avec votre ordinateur.",
  "Android asks for “All files access” before it lets an app do that. Lazuli only uses its own folder.":
    "Pour cela, Android demande d’autoriser « l’accès à tous les fichiers ». Lazuli n’utilise que son propre dossier.",
  "Allow access…": "Autoriser l’accès…",

  // Creating a project
  "New project": "Nouveau projet",
  "Project name": "Nom du projet",
  "Create project": "Créer le projet",
  "Choose where to keep it.": "Choisissez où le garder.",
  "Give the project a name.": "Donnez un nom au projet.",
  "Creates {path}": "Crée {path}",
  "Where should the project folder go?": "Où mettre le dossier du projet ?",
  "Could not create the project": "Impossible de créer le projet",
  Name: "Nom",
  Location: "Emplacement",
  "Browse…": "Parcourir…",
  "Start date": "Date de début",
  "Day 1. Set it back to the day the work really started.":
    "Jour 1. Reculez-la au jour où le travail a vraiment commencé.",
  "Day 1": "Jour 1",
  "Day 1 is {date}.": "Le jour 1 est le {date}.",
  "Your latest entry becomes Day {day}.":
    "Votre dernière entrée devient le jour {day}.",
  "1 entry falls before this date, down to Day {day}.":
    "1 entrée tombe avant cette date, jusqu’au jour {day}.",
  "{count} entries fall before this date, down to Day {day}.":
    "{count} entrées tombent avant cette date, jusqu’au jour {day}.",
  "Could not change the start date": "Impossible de changer la date de début",
  "A journal date: an entry written at 01:00 counts as the day before.":
    "Une date de journal : une entrée écrite à 01:00 compte pour la veille.",

  // The project
  "Click to change the cover": "Cliquer pour changer la couverture",
  "The project's name. Markdown works here":
    "Le nom du projet. Le Markdown fonctionne ici",
  "1 entry": "1 entrée",
  "{count} entries": "{count} entrées",
  "started {date}": "commencé le {date}",
  "Change the start date": "Changer la date de début",
  // Short, because it shares a phone's width with the rest of the toolbar.
  "New entry": "+ Entrée",
  "Newest ↓": "Récentes ↓",
  "Oldest ↑": "Anciennes ↑",
  "Reverse the timeline": "Inverser la chronologie",
  "Could not rename the project": "Impossible de renommer le projet",
  "Could not save the sort order": "Impossible d’enregistrer l’ordre",
  "No entries yet. Add the first one to start the timeline.":
    "Aucune entrée. Ajoutez la première pour commencer la chronologie.",
  "Who wrote this": "Qui a écrit ceci",
  "No note": "Pas de note",
  "No note yet": "Pas encore de note",
  "Entry illustration": "Image de l’entrée",
  "Delete entry": "Supprimer l’entrée",
  "{date} — click to switch every date":
    "{date} — cliquer pour changer toutes les dates",
  "Could not save the date format": "Impossible d’enregistrer le format de date",
  "Could not add an entry": "Impossible d’ajouter une entrée",

  // An entry that arrived twice
  "This entry came back from a merge in two versions. Keep one.":
    "Cette entrée est revenue d’une fusion en deux versions. Gardez-en une.",
  "Two copies of this entry arrived. Keep one.":
    "Cette entrée est arrivée en deux exemplaires. Gardez-en un.",
  "Keep this one": "Garder celle-ci",
  "The one you do not keep goes to the project's trash, not away.":
    "Celle que vous ne gardez pas va dans la corbeille du projet, elle n’est pas perdue.",
  "that version": "cette version",
  "Kept {version}": "Version gardée : {version}",
  "Could not settle that entry": "Impossible de régler cette entrée",

  // The entry editor and the viewer
  "This entry is gone.": "Cette entrée n’existe plus.",
  "What happened today?": "Que s’est-il passé aujourd’hui ?",
  Note: "Note",
  Date: "Date",
  "Images ({count})": "Images ({count})",
  "Markdown: **bold**, *italic*, `code`, ~~struck~~, # headings and - lists":
    "Markdown : **gras**, *italique*, `code`, ~~barré~~, # titres et - listes",
  "Markdown: **bold**, *italic*, `code` and ~~struck~~":
    "Markdown : **gras**, *italique*, `code` et ~~barré~~",
  "Could not change the date": "Impossible de changer la date",
  "Could not save the note": "Impossible d’enregistrer la note",
  "Could not choose that image": "Impossible de choisir cette image",
  "Could not delete the entry": "Impossible de supprimer l’entrée",
  "Could not open the spelling suggestions":
    "Impossible d’ouvrir les suggestions d’orthographe",
  "the entry from {date}": "l’entrée du {date}",
  "Deleted {what}": "Supprimé : {what}",
  "Cover image": "Image de couverture",
  "Could not set the cover": "Impossible de choisir la couverture",
  "No image chosen": "Aucune image choisie",

  // Pictures
  "Take a photo…": "Prendre une photo…",
  "Choose from gallery…": "Choisir dans la galerie…",
  "No images yet.": "Aucune image pour l’instant.",
  "Every image you add is kept.": "Toutes les images ajoutées sont gardées.",
  "Drop images here, or paste one — a file, a screenshot, or a copied path. Every image you add is kept.":
    "Déposez des images ici, ou collez-en une : un fichier, une capture d’écran ou un chemin copié. Toutes les images ajoutées sont gardées.",
  "{name} (chosen)": "{name} (choisie)",
  "{name} — click to choose": "{name} — cliquer pour choisir",
  "Delete image": "Supprimer l’image",
  "Added {name}": "{name} ajoutée",
  "Added 1 image": "1 image ajoutée",
  "Added {count} images": "{count} images ajoutées",
  "Added {count}, one as {name}": "{count} images ajoutées, dont une sous le nom {name}",
  "Nothing added: those files are not images Lazuli can show.":
    "Rien d’ajouté : Lazuli ne sait pas afficher ces fichiers.",
  "Could not add that image": "Impossible d’ajouter cette image",
  "Could not add those images": "Impossible d’ajouter ces images",
  "Waiting for the camera…": "En attente de la caméra…",
  "Take photo": "Prendre la photo",
  Cancel: "Annuler",
  "Switch camera": "Changer de caméra",
  "The camera has not started yet — try again in a moment.":
    "La caméra n’a pas encore démarré, réessayez dans un instant.",
  "This machine cannot draw the photo.": "Cet appareil ne peut pas créer la photo.",
  "The photo could not be encoded.": "La photo n’a pas pu être encodée.",
  "Could not save the photo": "Impossible d’enregistrer la photo",
  "Lazuli was not allowed to use the camera. Windows and the app both have to permit it.":
    "Lazuli n’a pas le droit d’utiliser la caméra. Windows et l’application doivent tous deux l’autoriser.",
  "No camera was found on this machine.": "Aucune caméra trouvée sur cet appareil.",
  "The camera is already in use by another app.":
    "La caméra est déjà utilisée par une autre application.",
  "The camera could not be started: {error}":
    "La caméra n’a pas pu démarrer : {error}",

  // The trash
  Trash: "Corbeille",
  "Reading…": "Lecture…",
  "Could not read the trash": "Impossible de lire la corbeille",
  "Nothing deleted. What you delete waits here for thirty days.":
    "Rien de supprimé. Ce que vous supprimez attend ici trente jours.",
  "Deleted things wait here for thirty days, then go to the Recycle Bin. The folder is in your project, so you can also dig through it yourself.":
    "Ce que vous supprimez attend ici trente jours, puis va dans la corbeille du système. Le dossier est dans votre projet : vous pouvez aussi y fouiller vous-même.",
  "Deleted things wait here for thirty days, then are gone for good. The folder is in your project, so you can also dig through it yourself.":
    "Ce que vous supprimez attend ici trente jours, puis disparaît pour de bon. Le dossier est dans votre projet : vous pouvez aussi y fouiller vous-même.",
  "Put back": "Remettre",
  "In the Recycle Bin": "Dans la corbeille du système",
  "Gone for good": "Disparu pour de bon",
  "Could not put it back": "Impossible de le remettre",
  "Deleted today": "Supprimé aujourd’hui",
  "Deleted yesterday": "Supprimé hier",
  "Deleted {days} days ago": "Supprimé il y a {days} jours",
  "going to the Recycle Bin": "part dans la corbeille du système",
  "about to go for good": "sur le point de disparaître",
  "1 day left": "encore 1 jour",
  "{days} days left": "encore {days} jours",

  // You, and everybody else
  You: "Vous",
  "Your name and picture": "Votre nom et votre photo",
  "{name} — your name and picture": "{name} — votre nom et votre photo",
  "Remove picture": "Retirer la photo",
  "Your name": "Votre nom",
  "Choose a picture": "Choisir une photo",
  Change: "Changer",
  "Could not change your name": "Impossible de changer votre nom",
  "Could not remove the picture": "Impossible de retirer la photo",
  "Could not use that picture": "Impossible d’utiliser cette photo",
  "Could not change how you appear here":
    "Impossible de changer votre nom dans ce projet",
  "Your name and picture are yours rather than any project's. They are copied into each project you write in, so whoever else opens it can see who wrote what — and a project only you write in shows neither.":
    "Votre nom et votre photo sont à vous et non à un projet. Ils sont copiés dans chaque projet où vous écrivez, pour que les autres sachent qui a écrit quoi. Un projet où vous êtes seul à écrire n’affiche ni l’un ni l’autre.",
  "In {project}": "Dans {project}",
  "Left empty, your own name shows. Filled in, it is used in this project and nowhere else.":
    "Laissé vide, votre nom habituel s’affiche. Rempli, il sert dans ce projet et nulle part ailleurs.",
  "Which of these is you?": "Lequel est vous ?",
  "This project has entries by people this device does not know yet. If one of them is you, writing from another device, choose it: this device then writes as them, with their name and picture, and your entries stay under one name.":
    "Ce projet contient des entrées de personnes que cet appareil ne connaît pas encore. Si l’une d’elles est vous, depuis un autre appareil, choisissez-la : cet appareil écrira sous le même nom, avec la même photo, et vos entrées resteront réunies.",
  "None of these": "Aucun",
  "You are new to this project. You will not be asked about these people again.":
    "Vous êtes nouveau dans ce projet. La question ne sera plus posée pour ces personnes.",
  "This device now writes as {name}": "Cet appareil écrit maintenant sous le nom {name}",
  "Could not settle who you are": "Impossible d’enregistrer votre choix",

  // Appearance
  Appearance: "Apparence",
  Language: "Langue",
  Theme: "Thème",
  System: "Système",
  Light: "Clair",
  Dark: "Sombre",
  Background: "Fond",
  Accent: "Accent",
  "The colour you mixed. Click to use it, and to change it":
    "Votre couleur. Cliquer pour l’utiliser et la modifier",
  "Custom background colour": "Couleur de fond personnalisée",
  "Custom accent colour": "Couleur d’accent personnalisée",
  Gold: "Or",
  Amber: "Ambre",
  Coral: "Corail",
  Rose: "Rose",
  Violet: "Violet",
  Sky: "Ciel",
  Teal: "Sarcelle",
  Lime: "Citron vert",
  Lazuli: "Lazuli",
  Ink: "Encre",
  Bistre: "Bistre",
  Verdigris: "Vert-de-gris",
  Porphyry: "Porphyre",
  Haze: "Brume",
  Mist: "Bruine",
  Paper: "Papier",
  Vellum: "Vélin",
  Linen: "Lin",

  // Dates and gaps
  "Day {day}": "Jour {day}",
  "1 day": "1 jour",
  "{count} days": "{count} jours",
  "{count} months": "{count} mois",
  "{count} years": "{count} ans",

  // The window
  Maximise: "Agrandir",
  Minimise: "Réduire",
  Close: "Fermer",
  Restore: "Restaurer",
  "Could not maximise the window": "Impossible d’agrandir la fenêtre",
  "Could not minimise the window": "Impossible de réduire la fenêtre",
  "Could not close the window": "Impossible de fermer la fenêtre",
  "Could not switch fullscreen": "Impossible de changer le plein écran",

  // Messages
  Undo: "Annuler",
  "Could not undo": "Impossible d’annuler",
  "Nothing to undo.": "Rien à annuler.",
  "Click to dismiss": "Cliquer pour fermer",
  "{context}: {detail}": "{context} : {detail}",
};
