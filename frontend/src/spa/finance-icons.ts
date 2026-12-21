// Shared ledger glyph geometry as data; rendered by Vue SVG nodes.
export const FINANCE_GLYPHS: Record<string, [string, Record<string,string> ][]> = {
  spark: [["path",{d:"M10 3l2.4 6.6L19 12l-6.6 2.4L10 21l-2.4-6.6L1 12l6.6-2.4z M19 2v6m-3-3h6"}]],
  chart: [["path",{d:"M3 3v18h18M8 16v-5m5 5V5m5 11V8"}]],
  check: [["path",{d:"M4 12l5 5L20 6"}]],
  clear: [["path",{d:"M6 6l12 12M18 6L6 18"}]],
  refresh: [["path",{d:"M21 11a9 9 0 1 0-2 7M21 4v7h-7"}]],
  calendar: [["path",{d:"M3 6h18v15H3zM7 3v6m10-6v6M3 11h18"}]],
  print: [["path",{d:"M6 8V3h12v5M6 17H3V8h18v9h-3M6 14h12v7H6zM17 11h1"}]],
  pie: [["path",{d:"M10 3a9 9 0 1 0 11 11H10zM14 2v8h8a9 9 0 0 0-8-8z"}]],
  trend: [["path",{d:"M3 17l6-6 4 4 8-9m-6 0h6v6"}]],
  down: [["path",{d:"M18 6L6 18M6 7v11h11"}]],
  up: [["path",{d:"M6 18L18 6M7 6h11v11"}]],
  "cart": [
    [
      "circle",
      {
        "cx": "9",
        "cy": "20",
        "r": "1.6"
      }
    ],
    [
      "circle",
      {
        "cx": "17",
        "cy": "20",
        "r": "1.6"
      }
    ],
    [
      "path",
      {
        "d": "M3 3h2l2.4 12.2a1 1 0 0 0 1 .8h8.9a1 1 0 0 0 1-.8L20 8H6"
      }
    ]
  ],
  "users": [
    [
      "path",
      {
        "d": "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"
      }
    ],
    [
      "circle",
      {
        "cx": "9",
        "cy": "7",
        "r": "4"
      }
    ],
    [
      "path",
      {
        "d": "M22 21v-2a4 4 0 0 0-3-3.87"
      }
    ],
    [
      "path",
      {
        "d": "M16 3.13a4 4 0 0 1 0 7.75"
      }
    ]
  ],
  "home": [
    [
      "path",
      {
        "d": "m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"
      }
    ],
    [
      "path",
      {
        "d": "M9 22V12h6v10"
      }
    ]
  ],
  "briefcase": [
    [
      "rect",
      {
        "x": "2",
        "y": "7",
        "width": "20",
        "height": "14",
        "rx": "2"
      }
    ],
    [
      "path",
      {
        "d": "M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"
      }
    ]
  ],
  "code": [
    [
      "path",
      {
        "d": "m16 18 6-6-6-6"
      }
    ],
    [
      "path",
      {
        "d": "m8 6-6 6 6 6"
      }
    ]
  ],
  "wallet": [
    [
      "path",
      {
        "d": "M21 12V7H5a2 2 0 0 1 0-4h14v4"
      }
    ],
    [
      "path",
      {
        "d": "M3 5v14a2 2 0 0 0 2 2h16v-5"
      }
    ],
    [
      "path",
      {
        "d": "M18 12a2 2 0 0 0 0 4h4v-4Z"
      }
    ]
  ],
  "car": [
    [
      "path",
      {
        "d": "M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9-1.8-.5-4.5-1.1-4.5-1.1s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2"
      }
    ],
    [
      "circle",
      {
        "cx": "7",
        "cy": "17",
        "r": "2"
      }
    ],
    [
      "path",
      {
        "d": "M9 17h6"
      }
    ],
    [
      "circle",
      {
        "cx": "17",
        "cy": "17",
        "r": "2"
      }
    ]
  ],
  "bank": [
    [
      "path",
      {
        "d": "m3 9 9-6 9 6v1H3z"
      }
    ],
    [
      "path",
      {
        "d": "M5 10v10M9.5 10v10M14.5 10v10M19 10v10"
      }
    ],
    [
      "path",
      {
        "d": "M3 20h18"
      }
    ]
  ],
  "wifi": [
    [
      "path",
      {
        "d": "M5 12.55a11 11 0 0 1 14.08 0"
      }
    ],
    [
      "path",
      {
        "d": "M1.42 9a16 16 0 0 1 21.16 0"
      }
    ],
    [
      "path",
      {
        "d": "M8.53 15.11a6 6 0 0 1 6.95 0"
      }
    ],
    [
      "circle",
      {
        "cx": "12",
        "cy": "19",
        "r": "1"
      }
    ]
  ],
  "shirt": [
    [
      "path",
      {
        "d": "M20.38 3.46 16 2a4 4 0 0 1-8 0L3.62 3.46a2 2 0 0 0-1.34 2.23l.58 3.47a1 1 0 0 0 .99.84H6v10c0 1.1.9 2 2 2h8a2 2 0 0 0 2-2V10h2.15a1 1 0 0 0 .99-.84l.58-3.47a2 2 0 0 0-1.34-2.23z"
      }
    ]
  ],
  "heart": [
    [
      "path",
      {
        "d": "M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"
      }
    ]
  ],
  "pill": [
    [
      "path",
      {
        "d": "M10.5 20.5a4.95 4.95 0 1 1-7-7l6-6a4.95 4.95 0 1 1 7 7Z"
      }
    ],
    [
      "path",
      {
        "d": "m8.5 8.5 7 7"
      }
    ]
  ],
  "tag": [
    [
      "path",
      {
        "d": "M3 3h8l10 10-8 8L3 11z"
      }
    ],
    [
      "circle",
      {
        "cx": "8",
        "cy": "8",
        "r": "1.5"
      }
    ]
  ],
  "edit": [
    [
      "path",
      {
        "d": "M12 20h9"
      }
    ],
    [
      "path",
      {
        "d": "M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"
      }
    ]
  ],
  "trash": [
    [
      "path",
      {
        "d": "M3 6h18"
      }
    ],
    [
      "path",
      {
        "d": "M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"
      }
    ],
    [
      "path",
      {
        "d": "M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"
      }
    ],
    [
      "path",
      {
        "d": "M10 11v6"
      }
    ],
    [
      "path",
      {
        "d": "M14 11v6"
      }
    ]
  ],
  "upload": [
    [
      "path",
      {
        "d": "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"
      }
    ],
    [
      "path",
      {
        "d": "m7 8 5-5 5 5"
      }
    ],
    [
      "path",
      {
        "d": "M12 3v12"
      }
    ]
  ],
  "coins": [
    [
      "circle",
      {
        "cx": "8",
        "cy": "8",
        "r": "6"
      }
    ],
    [
      "path",
      {
        "d": "M18.09 10.37A6 6 0 1 1 10.34 18"
      }
    ],
    [
      "path",
      {
        "d": "M7 6h1v4"
      }
    ],
    [
      "path",
      {
        "d": "m16.71 13.88.7.71-2.82 2.82"
      }
    ]
  ],
  "receipt": [
    [
      "path",
      {
        "d": "M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z"
      }
    ],
    [
      "path",
      {
        "d": "M16 8h-6a2 2 0 1 0 0 4h4a2 2 0 1 1 0 4H8"
      }
    ],
    [
      "path",
      {
        "d": "M12 17.5v-11"
      }
    ]
  ],
  "layout": [
    [
      "rect",
      {
        "x": "3",
        "y": "3",
        "width": "18",
        "height": "18",
        "rx": "2"
      }
    ],
    [
      "path",
      {
        "d": "M3 9h18"
      }
    ],
    [
      "path",
      {
        "d": "M9 21V9"
      }
    ]
  ]
}
export const CATEGORY_GLYPH_IDS: Record<string,string> = {
  food: "cart", family: "users", housing: "home", work: "briefcase",
  project: "code", saving: "wallet", transport: "car", loans: "bank",
  bills: "wifi", clothing: "shirt", charity: "heart", health: "pill",
}
export const CATEGORY_GLYPH_RULES: [RegExp,string][] = [
  [/food|drink|grocer|cafe|restaurant|snack|غذا|خوراک|خواربار|میوه|رستوران|کافه/, "cart"],
  [/famil|kid|child|home care|خانواده|فرزند|بچه/, "users"],
  [/hous|rent|mortgage|home|building|construct|اجاره|خانه|مسکن|ساخت/, "home"],
  [/work|career|growth|course|book|کار|شغل|رشد|کتاب|دوره/, "briefcase"],
  [/project|software|tool|host|domain|پروژه|نرم|هاست|دامنه/, "code"],
  [/sav|invest|fund|پس‌انداز|سرمایه|صندوق|ذخیره/, "wallet"],
  [/transport|fuel|gas|taxi|bus|train|car|حمل|سوخت|تاکسی|اتوبوس|قطار|خودرو|ماشین/, "car"],
  [/loan|debt|installment|bank|credit|وام|اقساط|بانک|بدهی|قرض/, "bank"],
  [/bill|internet|vpn|phone|mobile|utility|قبض|اینترنت|تلفن|موبایل|شارژ/, "wifi"],
  [/cloth|wear|shirt|پوشاک|لباس|کفش/, "shirt"],
  [/charit|donat|zakat|khums|خیریه|صدقه|کمک|زکات|خمس/, "heart"],
  [/health|medic|doctor|pharma|dentist|سلامت|دارو|پزشک|دندان|درمان/, "pill"],
]

export const CATEGORY_GLYPH_NAMES = ['cart','users','home','briefcase','code','wallet','car','bank','wifi','shirt','heart','pill','tag']
export const CATEGORY_GLYPH_LABELS: Record<string,string> = {cart:'Cart',users:'People',home:'Home',briefcase:'Work',code:'Project',wallet:'Savings',car:'Transport',bank:'Loans',wifi:'Bills',shirt:'Clothing',heart:'Charity',pill:'Health',tag:'Other'}
export function categoryGlyph(category?:{icon?:string;id:string;label:string}) {
  if (!category) return 'tag'
  if (category.icon && CATEGORY_GLYPH_NAMES.includes(category.icon)) return category.icon
  if (Object.hasOwn(CATEGORY_GLYPH_IDS,category.id)) return CATEGORY_GLYPH_IDS[category.id]
  return CATEGORY_GLYPH_RULES.find(([pattern])=>pattern.test((category.label||category.id).toLowerCase()))?.[1] || 'tag'
}
