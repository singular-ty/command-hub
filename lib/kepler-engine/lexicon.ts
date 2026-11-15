/**
 * Rule lexicons for entity extraction. The organization list is the "Major Companies"
 * and lab/agency set named on the Operation Tumbleweed website (entities-overview.html and
 * pages/*.html); acronyms map to their expansions; technology terms are the research
 * vocabulary of the Tumbleweed / EchoPulse corpora. A lexicon hit is a name match,
 * not a claim about the entity.
 *
 * Designed by Christian Wilford (s3v3n), Founder, Singular/ty Defense Solutions, LLC.
 */

export const ORG_LEXICON: string[] = [
  "Lockheed Martin Corporation", "Lockheed Martin Skunk Works", "Lockheed Martin", "Skunk Works",
  "Northrop Grumman Corporation", "Northrop Grumman", "Raytheon Technologies Corporation", "Raytheon Technologies", "Raytheon",
  "Boeing Company", "Boeing", "General Atomics", "Bechtel Corporation", "Bechtel", "Honeywell International Inc.", "Honeywell",
  "Palantir Technologies", "Palantir", "L3Harris Technologies", "L3Harris", "Leidos Holdings, Inc.", "Leidos", "DynCorp International", "DynCorp",
  "Ryder Systems, Inc.", "Ryder Systems", "Fluor Corporation", "Fluor", "Parsons Corporation", "KBR, Inc.", "KBR", "AECOM",
  "Sandia National Laboratories", "Los Alamos National Laboratory", "Lawrence Livermore National Laboratory", "Oak Ridge National Laboratory",
  "Battelle Memorial Institute", "Battelle", "Department of Energy", "Department of Defense", "General Dynamics", "BAE Systems", "SAIC",
  "Booz Allen Hamilton", "MITRE", "RAND Corporation", "Jet Propulsion Laboratory", "Wright-Patterson Air Force Base", "Edwards Air Force Base",
  "Kirtland Air Force Base", "White Sands Missile Range", "Air Force Research Laboratory", "Naval Research Laboratory", "Office of Naval Research",
  "In-Q-Tel", "CBMM", "Companhia Brasileira de Metalurgia e Mineração", "ATI", "Wah Chang", "Niobium Tantalum Producers",
]

/** Acronym → expansion (case-sensitive, whole word). */
export const ACRONYMS: Record<string, string> = {
  DARPA: "Defense Advanced Research Projects Agency",
  IARPA: "Intelligence Advanced Research Projects Activity",
  NASA: "National Aeronautics and Space Administration",
  DOE: "Department of Energy",
  DoE: "Department of Energy",
  DOD: "Department of Defense",
  DoD: "Department of Defense",
  CIA: "Central Intelligence Agency",
  NSA: "National Security Agency",
  NRO: "National Reconnaissance Office",
  AFRL: "Air Force Research Laboratory",
  ONR: "Office of Naval Research",
  NRL: "Naval Research Laboratory",
  SNL: "Sandia National Laboratories",
  LANL: "Los Alamos National Laboratory",
  LLNL: "Lawrence Livermore National Laboratory",
  ORNL: "Oak Ridge National Laboratory",
  JPL: "Jet Propulsion Laboratory",
  USPTO: "United States Patent and Trademark Office",
  CBMM: "Companhia Brasileira de Metalurgia e Mineração",
}

export const TECH_LEXICON: string[] = [
  "niobium", "tantalum", "superconductor", "superconductivity", "superconducting", "metamaterial", "metamaterials", "graphene",
  "directed energy", "directed-energy weapons", "laser", "maser", "microwave weapon", "railgun", "hypersonic", "scramjet", "stealth",
  "radar-absorbent material", "plasma", "plasma propulsion", "ion propulsion", "antigravity", "anti-gravity", "electrogravitics",
  "gravitational propulsion", "zero-point energy", "quantum computing", "quantum", "nanotechnology", "nanomaterials", "energy storage",
  "neural interface", "brain-computer interface", "synthetic telepathy", "artificial intelligence", "machine learning", "neural network",
  "software-defined radio", "SDR", "signal processing", "spectrum analysis", "electromagnetic", "RF", "frequency hopping", "mesh network",
  "satellite", "drone", "UAV", "reverse engineering", "advanced materials", "alloy", "rare earth",
]

export const PROGRAM_PATTERN = /\b(?:(?:Project|Operation|Program)[ \t]+[A-Z][A-Za-z0-9-]+(?:[ \t]+[A-Z][A-Za-z0-9-]+)?|[A-Z][A-Za-z0-9-]+[ \t]+Program|TR-3B(?:[ \t]+Black[ \t]+Manta)?|Majestic[- ]12|MJ-12|Black Manta)\b/g

/** Words that make a "Project X" / "X Program" match a generic phrase rather than a named program. */
export const PROGRAM_STOPWORDS = new Set([
  "management", "manager", "name", "names", "overview", "template", "chat", "files", "file", "plan", "structure", "lead", "summary",
  "details", "goals", "scope", "status", "description", "folder", "root", "setup", "notes", "timeline", "phase", "board", "requirements",
  "speculated", "alleged", "identification", "exchange", "airbrushing", "prey", "crew", "the", "this", "that", "a", "an", "our", "your",
  "each", "any", "every", "new", "main", "pages", "page", "section", "tasks", "task", "templates", "title", "tracker", "rewards", "training", "loyalty", "affiliate", "referral", "partner", "beta", "pilot", "test",
])

/** Titles that precede a personal name. Bare "General"/"Captain" are excluded (they collide with names like "General Atomics"). */
export const PERSON_TITLES = ["Dr.", "Dr", "Prof.", "Professor", "Gen.", "Col.", "Colonel", "Adm.", "Admiral", "Sen.", "Senator", "Rep.", "Capt.", "Lt.", "Mr.", "Ms.", "Mrs.", "Sgt."]

/** Capitalized words that look like names but are not places when matched bare. */
export const LOCATION_STOPWORDS = new Set([
  "mobile", "reading", "nice", "bath", "orange", "phoenix", "aurora", "deal", "split", "hope", "unity", "victoria", "march", "may", "eagle",
  "liberty", "independence", "concord", "commerce", "industry", "university", "temple", "enterprise", "progress", "union", "lincoln", "jackson",
  "washington", "franklin", "madison", "columbia", "georgia", "jordan", "chad", "israel", "salem", "troy", "athens", "cairo", "paris", "berlin",
])

/** Bare city names are only matched at or above this population (reduces false positives). */
export const BARE_CITY_MIN_POPULATION = 250_000
