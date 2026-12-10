"""Ugandan curriculum catalogue: levels, standard classes and subjects."""

LEVELS = [
    {"key": "nursery", "label": "Nursery / Pre-Primary", "short": "Nursery", "desc": "Baby, Middle & Top class"},
    {"key": "primary", "label": "Primary", "short": "Primary", "desc": "P.1 - P.7"},
    {"key": "olevel", "label": "Secondary - Ordinary Level", "short": "O-Level", "desc": "S.1 - S.4"},
    {"key": "alevel", "label": "Secondary - Advanced Level", "short": "A-Level", "desc": "S.5 - S.6 (Upper Secondary)"},
]
LEVEL_KEYS = [l["key"] for l in LEVELS]


def _cls(names):
    return [{"name": n, "code": n.replace(".", "")} for n in names]


CLASSES = {
    "nursery": [
        {"name": "Baby Class", "code": "BABY"},
        {"name": "Middle Class", "code": "MIDDLE"},
        {"name": "Top Class", "code": "TOP"},
    ],
    "primary": _cls(["P.1", "P.2", "P.3", "P.4", "P.5", "P.6", "P.7"]),
    "olevel": _cls(["S.1", "S.2", "S.3", "S.4"]),
    "alevel": _cls(["S.5", "S.6"]),
}


def S(name, code, core=False, sub=False):
    return {"name": name, "code": code, "core": core, "sub": sub}


_LANGS = [
    ("Luganda", "LUG"), ("Runyakitara", "RUN"), ("Lusoga", "LSG"), ("Ateso", "ATE"),
    ("Lugbara", "LGB"), ("Leb Acholi", "ACH"),
]
_FOREIGN = [("French", "FRE"), ("German", "GER"), ("Arabic", "ARA"), ("Latin", "LAT"), ("Chinese", "CHI")]

SUBJECTS = {
    "nursery": [
        S("Language Development (Literacy)", "LIT"),
        S("Numeracy (Number Work)", "NUM"),
        S("Reading", "READ"),
        S("Writing", "WRT"),
        S("Health Habits", "HH"),
        S("Social Development", "SD"),
        S("Environment & Science", "ENV"),
        S("Religious Education", "RE"),
        S("Creative Arts (Art & Craft)", "ART"),
        S("Music, Dance & Drama", "MDD"),
        S("Physical Education (Play)", "PE"),
        S("Local Language", "LL"),
    ],
    "primary": [
        S("English Language", "ENG", core=True),
        S("Mathematics", "MTC", core=True),
        S("Science", "SCI", core=True),
        S("Social Studies", "SST", core=True),
        S("Religious Education (CRE/IRE)", "RE"),
        S("Literacy I (Local Language)", "LIT1"),
        S("Literacy II (English)", "LIT2"),
        S("Reading", "READ"),
        S("Writing", "WRT"),
        S("Kiswahili", "KIS"),
        S("Local Language (Luganda etc.)", "LLG"),
        S("Creative Arts & Physical Education (CAPE)", "CAPE"),
        S("Art & Craft", "ART"),
        S("Music, Dance & Drama", "MDD"),
        S("Physical Education", "PE"),
        S("Health Education", "HE"),
        S("Agriculture", "AGR"),
        S("Computer Studies (ICT)", "ICT"),
        S("Arabic", "ARA"),
        S("French", "FRE"),
    ],
    "olevel": [
        S("English Language", "ENG"),
        S("Mathematics", "MTC"),
        S("Biology", "BIO"),
        S("Chemistry", "CHEM"),
        S("Physics", "PHY"),
        S("Geography", "GEO"),
        S("History & Political Education", "HIST"),
        S("Christian Religious Education (CRE)", "CRE"),
        S("Islamic Religious Education (IRE)", "IRE"),
        S("Entrepreneurship Education", "ENT"),
        S("Kiswahili", "KIS"),
        S("Physical Education", "PE"),
        S("Agriculture", "AGR"),
        S("ICT / Computer Studies", "ICT"),
        S("Art & Design", "ART"),
        S("Performing Arts (Music, Dance & Drama)", "PA"),
        S("Technology & Design", "TD"),
        S("Nutrition & Food Technology", "NFT"),
        S("Literature in English", "LIT"),
        *[S(n, c) for n, c in _LANGS],
        S("Dhopadhola", "DHO"),
        S("Lumasaaba", "LMS"),
        *[S(n, c) for n, c in _FOREIGN],
        S("Commerce", "COM"),
        S("Principles of Accounts", "POA"),
        S("Technical Drawing", "TDR"),
        S("Woodwork", "WW"),
        S("Metalwork", "MW"),
    ],
    "alevel": [
        S("General Paper", "GP", sub=True),
        S("Subsidiary ICT", "SICT", sub=True),
        S("Subsidiary Mathematics", "SMTC", sub=True),
        S("Mathematics (Principal)", "MTC"),
        S("Physics", "PHY"),
        S("Chemistry", "CHEM"),
        S("Biology", "BIO"),
        S("Geography", "GEO"),
        S("History", "HIST"),
        S("Economics", "ECON"),
        S("Entrepreneurship Education", "ENT"),
        S("Literature in English", "LIT"),
        S("Divinity (CRE)", "CRE"),
        S("Islamic Religious Education (IRE)", "IRE"),
        S("Fine Art", "ART"),
        S("Agriculture", "AGR"),
        S("Technical Drawing", "TDR"),
        S("Nutrition & Food Technology", "NFT"),
        S("Kiswahili", "KIS"),
        *[S(n, c) for n, c in _LANGS],
        *[S(n, c) for n, c in _FOREIGN],
        S("Performing Arts", "PA"),
        S("Physical Education", "PE"),
    ],
}

DEFAULT_ASSESSMENTS = [
    {"name": "Beginning of Term", "short": "BOT", "out_of": 100, "weight": 20, "sort_order": 1},
    {"name": "Mid Term", "short": "MOT", "out_of": 100, "weight": 30, "sort_order": 2},
    {"name": "End of Term", "short": "EOT", "out_of": 100, "weight": 50, "sort_order": 3},
]
