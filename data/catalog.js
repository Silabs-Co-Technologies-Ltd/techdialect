/**
 * Port of adult_catalog.py, curriculum_catalog.py, stem_learning.py, and
 * constants from smart_translation_system.py.
 */

export const ADULT_LEVEL = "Everyday Tech";
export const CORE_LEVEL = "Core Learning";

export const SCHOOL_LESSONS = [
  { slug: "plant-food", title: "How plants make food", subject: "Basic Science", level: CORE_LEVEL, concept: "Photosynthesis", explanation: "Plants use sunlight, water and carbon dioxide from the air to make food. During this process they release oxygen.", question: "What provides energy for photosynthesis?", options: ["Sunlight", "Soil alone", "Wind"], answer: 0 },
  { slug: "fractions", title: "Fractions in everyday life", subject: "Mathematics", level: CORE_LEVEL, concept: "Fractions", explanation: "A fraction describes part of a whole. If a cake is divided equally into four pieces, one piece is one quarter.", question: "What fraction is one of four equal pieces?", options: ["One quarter", "One half", "One whole"], answer: 0 },
  { slug: "water-cycle", title: "Where rain comes from", subject: "Basic Science", level: CORE_LEVEL, concept: "Water cycle", explanation: "Sunlight warms water and some changes into water vapour. Vapour cools into tiny droplets in clouds. Droplets can fall as rain.", question: "What is water changing into vapour called?", options: ["Evaporation", "Freezing", "Melting"], answer: 0 },
  { slug: "computer-input", title: "How computers receive information", subject: "Computing", level: CORE_LEVEL, concept: "Input devices", explanation: "An input device lets a person send information to a computer. Keyboards, microphones and touchscreens are common examples.", question: "Which device can send typed text to a computer?", options: ["Keyboard", "Loudspeaker", "Monitor"], answer: 0 },
  { slug: "simple-circuits", title: "Making a light shine", subject: "Technology", level: CORE_LEVEL, concept: "Electric circuit", explanation: "A simple circuit needs an energy source, conductors and a device such as a bulb. A complete circuit allows electric current to flow.", question: "What usually stops a bulb shining in a simple circuit?", options: ["An open switch", "A closed switch", "A complete wire connection"], answer: 0 },
  { slug: "place-value", title: "Understanding place value", subject: "Mathematics", level: CORE_LEVEL, concept: "Place value", explanation: "The position of a digit tells us its value. In 4,582, the digit 5 is in the hundreds place, so it represents 500.", question: "What does the digit 5 represent in 4,582?", options: ["5", "50", "500"], answer: 2 },
  { slug: "multiplication-arrays", title: "Multiplication using groups", subject: "Mathematics", level: CORE_LEVEL, concept: "Multiplication", explanation: "Multiplication can show equal groups. Three rows with four seeds in each row contain twelve seeds altogether: 3 × 4 = 12.", question: "How many seeds are in three groups of four?", options: ["12", "7", "16"], answer: 0 },
  { slug: "states-of-matter", title: "Solids, liquids and gases", subject: "Basic Science", level: CORE_LEVEL, concept: "States of matter", explanation: "Solids keep their shape, liquids take the shape of their container, and gases spread to fill available space. Water can exist as ice, liquid water or vapour.", question: "Which state of matter takes the shape of its container but has a fixed volume?", options: ["Gas", "Liquid", "Solid"], answer: 1 },
  { slug: "magnetism", title: "Discovering magnets", subject: "Basic Science", level: CORE_LEVEL, concept: "Magnetism", explanation: "A magnet can attract certain materials such as iron. Magnets have north and south poles. Opposite poles attract while like poles repel.", question: "What happens when two north poles face each other?", options: ["They repel", "They always attract", "They disappear"], answer: 0 },
  { slug: "human-senses", title: "How we sense our world", subject: "Basic Science", level: CORE_LEVEL, concept: "Five senses", explanation: "Our eyes help us see, ears detect sounds, the nose detects smells, the tongue helps us taste, and skin senses touch, temperature and pressure.", question: "Which sense organ helps us hear?", options: ["Skin", "Tongue", "Ear"], answer: 2 },
  { slug: "decimals", title: "Decimals in everyday money", subject: "Mathematics", level: CORE_LEVEL, concept: "Decimals", explanation: "Decimals can represent parts of a whole. The decimal 0.5 means five tenths, which is the same amount as one half.", question: "Which fraction has the same value as 0.5?", options: ["One tenth", "One half", "One quarter"], answer: 1 },
  { slug: "force-motion", title: "Pushes, pulls and movement", subject: "Basic Science", level: CORE_LEVEL, concept: "Forces and motion", explanation: "A force is a push or a pull. It can start, stop or change the direction or speed of a moving object. Kicking a ball applies a force.", question: "Which action applies a force to a stationary ball?", options: ["Pushing it", "Watching it", "Naming it"], answer: 0 },
  { slug: "soil-types", title: "Learning about soil", subject: "Basic Science", level: CORE_LEVEL, concept: "Soil types", explanation: "Soil supports plants and holds water and air. Sandy soil has larger grains and usually drains water faster than clay-rich soil. Different crops need different soil conditions.", question: "Which soil generally drains water more quickly?", options: ["Clay-rich soil", "Sandy soil", "Both always drain equally"], answer: 1 },
  { slug: "food-chains", title: "Living things depend on each other", subject: "Basic Science", level: CORE_LEVEL, concept: "Food chains", explanation: "A food chain shows how energy passes from one living thing to another. Plants use sunlight to make food. Animals may eat plants or other animals.", question: "Which organism often starts a simple land food chain?", options: ["A lion", "A hawk", "A green plant"], answer: 2 },
  { slug: "safe-internet", title: "Staying safe online", subject: "Computing", level: CORE_LEVEL, concept: "Internet safety", explanation: "A strong password helps protect an account. Do not share passwords, private addresses or personal photographs with strangers online. Ask someone you trust when something seems unsafe.", question: "What should you do if a stranger asks for your password online?", options: ["Keep it private and tell someone you trust", "Send it to them", "Post it publicly"], answer: 0 },
  { slug: "integers", title: "Positive and negative numbers", subject: "Mathematics", level: CORE_LEVEL, concept: "Integers", explanation: "Integers include positive whole numbers, negative whole numbers and zero. A temperature of minus 3 degrees can be written as −3.", question: "Which of these is an integer less than zero?", options: ["4", "−3", "0"], answer: 1 },
  { slug: "energy-transfer", title: "Energy changes form", subject: "Basic Science", level: CORE_LEVEL, concept: "Energy transformation", explanation: "Energy can change from one form into another. An electric bulb changes electrical energy into light and also produces heat.", question: "What useful energy form does a switched-on light bulb produce?", options: ["Sound only", "Wind only", "Light"], answer: 2 },
  { slug: "algorithm-steps", title: "Giving a computer clear instructions", subject: "Computing", level: CORE_LEVEL, concept: "Algorithms", explanation: "An algorithm is an ordered set of steps for solving a problem. A computer program follows instructions, so the order and clarity of each step matter.", question: "What is an algorithm?", options: ["A sequence of steps for a task", "A type of computer screen", "A password"], answer: 0 },
  { slug: "weather-climate", title: "Weather and climate are different", subject: "Basic Science", level: CORE_LEVEL, concept: "Weather and climate", explanation: "Weather describes conditions such as rain, wind and temperature at a particular time and place. Climate describes typical weather patterns over many years.", question: "Which describes climate?", options: ["Rain this afternoon", "Typical rainfall over many years", "A wind gust right now"], answer: 1 },
  { slug: "measurements-units", title: "Measuring things accurately", subject: "Mathematics", level: CORE_LEVEL, concept: "SI units", explanation: "Measurements use agreed units. Length can be measured in metres, mass in kilograms and time in seconds. Choosing the right unit makes results easier to compare.", question: "What is the SI unit for length?", options: ["Kilogram", "Second", "Metre"], answer: 2 },
  // First batch of English Language lessons
  { slug: "nouns-and-pronouns", title: "Nouns and pronouns in sentences", subject: "English Language", level: CORE_LEVEL, concept: "Nouns and pronouns", explanation: "A noun names a person, place, animal or thing, such as Amina, market, goat or book. A pronoun takes the place of a noun so we do not repeat it too often, for example: Amina read the book. She enjoyed it.", question: "In the sentence 'Tunde kicked the ball and he scored', which word is a pronoun?", options: ["he", "ball", "kicked"], answer: 0 },
  { slug: "verbs-and-tenses", title: "Action verbs and simple tenses", subject: "English Language", level: CORE_LEVEL, concept: "Simple tenses", explanation: "A verb shows an action or state of being. Simple present tense tells what happens regularly (She reads every day), simple past tells what already happened (She read yesterday), and simple future tells what will happen (She will read tomorrow).", question: "Which sentence is in the simple past tense?", options: ["They play football every Friday.", "They played football yesterday.", "They will play football tomorrow."], answer: 1 },
  { slug: "sentence-structure", title: "Building clear sentences", subject: "English Language", level: CORE_LEVEL, concept: "Subject, verb and object", explanation: "A complete sentence expresses a full thought and starts with a capital letter. Most simple English sentences follow the order Subject + Verb + Object, such as 'The farmer (subject) planted (verb) maize (object)'.", question: "In 'Chidi wrote a letter', what is the object?", options: ["Chidi", "wrote", "a letter"], answer: 2 },
  { slug: "context-clues", title: "Finding meaning from context clues", subject: "English Language", level: CORE_LEVEL, concept: "Context clues", explanation: "Context clues are hints in surrounding words that help you understand an unfamiliar word. For example, in 'The arid land had no rain for months, so the soil cracked', the clues 'no rain' and 'cracked' show that arid means very dry.", question: "In 'The exhausted runner collapsed after the long race and gasped for air', what does 'exhausted' mean?", options: ["Very tired", "Very angry", "Very early"], answer: 0 },
  { slug: "active-passive-voice", title: "Active and passive voice", subject: "English Language", level: CORE_LEVEL, concept: "Active and passive voice", explanation: "In active voice, the subject performs the action: 'The choir sang the anthem.' In passive voice, the object becomes the subject receiving the action: 'The anthem was sung by the choir.' Active voice is usually shorter and clearer.", question: "Which sentence is written in the active voice?", options: ["The window was broken by the wind.", "The wind broke the window.", "The letter was delivered by the clerk."], answer: 1 },
  { slug: "paragraph-writing", title: "Writing a clear paragraph", subject: "English Language", level: CORE_LEVEL, concept: "Topic sentences", explanation: "A strong paragraph focuses on one main idea. It begins with a topic sentence stating that idea, adds supporting sentences with facts or examples, and ends with a short concluding thought that ties everything together.", question: "What is the job of a topic sentence in a paragraph?", options: ["To list unrelated ideas", "To replace all punctuation marks", "To introduce the paragraph's main idea"], answer: 2 },
];

export const ADULT_LESSONS = [
  {
    slug: "smartphone-basics",
    title: "Understand your smartphone",
    subject: "Digital Foundations",
    level: ADULT_LEVEL,
    concept: "Smartphone navigation",
    explanation: "A smartphone can make calls, send messages, take photos and use applications. The home screen contains app icons, and Settings controls features such as sound and display.",
    steps: [
      "Unlock your phone using a method you can remember.",
      "Identify the Home, Back and Settings controls.",
      "Increase text size if small letters are difficult to read.",
    ],
    task: "Open Settings and locate the display or text-size option.",
    question: "What do you use to change the phone's text size?",
    options: ["Settings", "A SIM-card tray", "A phone case"],
    answer: 0,
  },
  {
    slug: "mobile-data-wifi",
    title: "Connect safely to the internet",
    subject: "Digital Foundations",
    level: ADULT_LEVEL,
    concept: "Mobile data and Wi-Fi",
    explanation: "Mobile data uses your network provider's connection and may consume a paid data bundle. Wi-Fi connects through a wireless network. Both allow you to browse websites and use online apps.",
    steps: [
      "Look for the Wi-Fi and mobile-data icons.",
      "Connect only to a network you trust.",
      "Check the remaining data balance using your provider's official method.",
    ],
    task: "Find the phone option that shows whether you are connected through Wi-Fi or mobile data.",
    question: "Which connection commonly uses a mobile network data bundle?",
    options: ["Bluetooth only", "Mobile data", "Airplane mode"],
    answer: 1,
  },
  {
    slug: "typing-and-voice",
    title: "Type messages and use voice input",
    subject: "Digital Foundations",
    level: ADULT_LEVEL,
    concept: "Text and voice input",
    explanation: "A phone keyboard lets you type messages and search. Some devices also support dictation using a microphone. Always check dictated text before you send it.",
    steps: [
      "Open a notes application.",
      "Type a short message and correct one word.",
      "If voice typing is available, dictate a sentence and check it before saving.",
    ],
    task: "Write a short shopping list in a notes app.",
    question: "What should you do before sending a voice-typed message?",
    options: ["Ignore the content", "Share it widely", "Read and correct the words"],
    answer: 2,
  },
  {
    slug: "photos-files",
    title: "Find and share photos and files",
    subject: "Digital Foundations",
    level: ADULT_LEVEL,
    concept: "Files and photo management",
    explanation: "Photos are usually stored in a gallery or photos app. Downloads and documents may appear in Files. Share only the files you intend to share and check the recipient.",
    steps: [
      "Take a photograph of a non-sensitive object.",
      "Find it in Photos or Gallery.",
      "Practice sharing it with someone you trust, or cancel before sending.",
    ],
    task: "Find your Downloads folder and identify one harmless file.",
    question: "What should you check before sharing a file?",
    options: ["The file and recipient", "Only the screen brightness", "Whether the phone is charging"],
    answer: 0,
  },
  {
    slug: "email-basics",
    title: "Use email for work and learning",
    subject: "Online Safety & Services",
    level: ADULT_LEVEL,
    concept: "Email",
    explanation: "Email allows people to send written messages and attachments. A subject line explains the topic. Carefully check recipient addresses and attachments before sending.",
    steps: [
      "Open your existing email app or visit your provider's official website.",
      "Draft a message with a meaningful subject.",
      "Check the recipient, then send to someone you trust or keep it as a draft.",
    ],
    task: "Draft a short professional email asking for information.",
    question: "What does an email subject line usually describe?",
    options: ["Your screen size", "What the message is about", "Your phone battery"],
    answer: 1,
  },
  {
    slug: "recognize-scams",
    title: "Recognize scams, fake links and OTP requests",
    subject: "Online Safety & Services",
    level: ADULT_LEVEL,
    concept: "Phishing and account security",
    explanation: "Criminals can impersonate banks, delivery companies or friends. Be cautious of urgent messages that demand money, passwords or one-time passwords (OTPs). Never share an OTP with another person.",
    steps: [
      "Read a sample suspicious message without opening its link.",
      "Look for pressure, fake websites or requests for secrets.",
      "Use an official app or trusted contact number to verify a claim.",
    ],
    task: "Write down two signs that a message may be fraudulent.",
    question: "What should you do when someone asks for your one-time password?",
    options: ["Share it only with a caller", "Post it in a group chat", "Keep it private and verify through official channels"],
    answer: 2,
  },
  {
    slug: "search-trust",
    title: "Search the web and check information",
    subject: "Online Safety & Services",
    level: ADULT_LEVEL,
    concept: "Online research and verification",
    explanation: "A search engine helps you find websites, but not every result is correct. Compare reliable sources and check dates before acting on health, finance or public-service information.",
    steps: [
      "Search for a simple how-to topic.",
      "Compare two sources and their publication dates.",
      "Look for the official agency or business website when relevant.",
    ],
    task: "Find instructions for changing text size on your phone from a reliable source.",
    question: "Which is the safer way to evaluate a surprising online claim?",
    options: ["Compare credible sources", "Trust the first result automatically", "Forward it before checking"],
    answer: 0,
  },
  {
    slug: "digital-payments",
    title: "Understand digital payments safely",
    subject: "Online Safety & Services",
    level: ADULT_LEVEL,
    concept: "Digital payment safety",
    explanation: "Digital payments can transfer money between accounts. Before confirming a payment, check the recipient and amount. Do not disclose your PIN or OTP to anyone, including people claiming to be support staff.",
    steps: [
      "Open your payment app without making a transfer.",
      "Find where recipient details and the amount would be confirmed.",
      "Practice identifying account alerts and the official support channel.",
    ],
    task: "List three checks to make before confirming a transfer; do not send money during this exercise.",
    question: "What should you confirm before making a transfer?",
    options: ["The recipient and amount", "The weather forecast", "Your photo gallery"],
    answer: 0,
  },
  {
    slug: "documents-cv",
    title: "Create a simple document or CV",
    subject: "Work, Business & AI",
    level: ADULT_LEVEL,
    concept: "Digital documents",
    explanation: "A document editor allows you to write, correct and format letters, CVs and reports. Clear headings and concise sentences make documents easier to read.",
    steps: [
      "Open a word-processing app or an offline document editor.",
      "Create a page with your name, skills and one experience example.",
      "Save a copy without sharing private details publicly.",
    ],
    task: "Create a simple practice CV using fictional contact information.",
    question: "Which tool is most suitable for writing a CV?",
    options: ["A calculator", "A document editor", "A flashlight"],
    answer: 1,
  },
  {
    slug: "spreadsheets-budget",
    title: "Use a spreadsheet for simple budgeting",
    subject: "Work, Business & AI",
    level: ADULT_LEVEL,
    concept: "Spreadsheets",
    explanation: "Spreadsheets organize numbers into rows and columns. Formulas can calculate totals. A simple income-and-expense sheet can help you understand your finances.",
    steps: [
      "Open a spreadsheet or draw a table on paper.",
      "Enter three fictional income and expense amounts.",
      "Add up the amounts, then compare the totals.",
    ],
    task: "Make a sample weekly budget with fictional figures.",
    question: "Which feature helps calculate totals in a spreadsheet?",
    options: ["A formula", "A wallpaper", "A camera filter"],
    answer: 0,
  },
  {
    slug: "sell-online",
    title: "Introduce a small business online",
    subject: "Work, Business & AI",
    level: ADULT_LEVEL,
    concept: "Digital business",
    explanation: "A small business can share product details online. Clear descriptions, accurate prices and respectful customer service help buyers understand an offer. Avoid posting private customer details publicly.",
    steps: [
      "Write a description of one product or service.",
      "Choose a realistic fictional price and a safe contact method.",
      "Review the draft for clarity and remove personal or misleading claims.",
    ],
    task: "Create a sample product listing without publishing it.",
    question: "Which is most helpful in an online product listing?",
    options: ["A misleading promise", "A clear description and accurate price", "A customer's private information"],
    answer: 1,
  },
  {
    slug: "ai-assistants",
    title: "Use AI assistants thoughtfully",
    subject: "Work, Business & AI",
    level: ADULT_LEVEL,
    concept: "Generative AI literacy",
    explanation: "An AI assistant can help draft text, explain concepts and suggest ideas. AI can make mistakes or invent facts, so verify important answers and never paste passwords, private documents or sensitive data.",
    steps: [
      "Write a harmless request asking AI to explain a phone setting.",
      "Ask for a simpler step-by-step explanation.",
      "Compare the response with a trusted source and correct any mistakes.",
    ],
    task: "Draft one prompt asking for help with a basic workplace task using fictional information.",
    question: "What should you do with an important answer from an AI assistant?",
    options: ["Trust it without checking", "Send your password for better results", "Verify it using reliable sources"],
    answer: 2,
  },
];

export const LESSONS = [...SCHOOL_LESSONS, ...ADULT_LESSONS];

export const LESSON_BY_SLUG = Object.fromEntries(LESSONS.map((l) => [l.slug, l]));

export const PATHWAYS = [
  {
    slug: "primary-4",
    title: "Everyday Science & Numbers",
    level: CORE_LEVEL,
    description: "Explore fractions, place value, multiplication, plants, matter, magnets and the senses.",
    lesson_slugs: ["fractions", "place-value", "multiplication-arrays", "plant-food", "states-of-matter", "magnetism", "human-senses"],
  },
  {
    slug: "primary-5",
    title: "Discoveries & Digital Safety",
    level: CORE_LEVEL,
    description: "Explore the water cycle, forces, soil, food chains, computers, decimals and staying safe online.",
    lesson_slugs: ["water-cycle", "force-motion", "soil-types", "food-chains", "computer-input", "decimals", "safe-internet"],
  },
  {
    slug: "jss-1",
    title: "Technology & Problem Solving",
    level: CORE_LEVEL,
    description: "Explore simple circuits, integers, units, energy, algorithms and weather patterns.",
    lesson_slugs: ["simple-circuits", "integers", "measurements-units", "energy-transfer", "algorithm-steps", "weather-climate"],
  },
  {
    slug: "english-foundations",
    title: "English Language Foundations",
    level: CORE_LEVEL,
    description: "Build reading, grammar, vocabulary and paragraph-writing skills through six starter lessons.",
    lesson_slugs: ["nouns-and-pronouns", "verbs-and-tenses", "sentence-structure", "context-clues", "active-passive-voice", "paragraph-writing"],
  },
  {
    slug: "adult-digital-basics",
    title: "Smartphones and Digital Confidence",
    level: ADULT_LEVEL,
    description: "Learn phones, connections, typing and everyday file management.",
    lesson_slugs: ["smartphone-basics", "mobile-data-wifi", "typing-and-voice", "photos-files"],
  },
  {
    slug: "adult-online-safety",
    title: "Online Safety and Everyday Services",
    level: ADULT_LEVEL,
    description: "Use email, search and payments safely, and recognize common scams.",
    lesson_slugs: ["email-basics", "recognize-scams", "search-trust", "digital-payments"],
  },
  {
    slug: "adult-work-ai",
    title: "Work, Business and AI Tools",
    level: ADULT_LEVEL,
    description: "Learn document skills, budgeting, online business and responsible AI.",
    lesson_slugs: ["documents-cv", "spreadsheets-budget", "sell-online", "ai-assistants"],
  },
];

export const PATHWAY_BY_SLUG = Object.fromEntries(PATHWAYS.map((p) => [p.slug, p]));

export const BADGE_LEVELS = [
  { threshold: 1000, slug: "legend", emoji: "🏆", label: "Legend", colour: "#f59e0b", dark: "#78350f" },
  { threshold: 500, slug: "platinum", emoji: "💎", label: "Platinum", colour: "#06b6d4", dark: "#164e63" },
  { threshold: 100, slug: "gold", emoji: "🥇", label: "Gold", colour: "#eab308", dark: "#713f12" },
  { threshold: 50, slug: "silver", emoji: "🥈", label: "Silver", colour: "#94a3b8", dark: "#1e293b" },
  { threshold: 10, slug: "bronze", emoji: "🥉", label: "Bronze", colour: "#c2914f", dark: "#431407" },
  { threshold: 1, slug: "seed", emoji: "🌱", label: "Seed", colour: "#22c55e", dark: "#14532d" },
];

export function getBadge(count) {
  for (const level of BADGE_LEVELS) {
    if (count >= level.threshold) {
      return level;
    }
  }
  return { threshold: 0, slug: "none", emoji: "—", label: "No badge yet", colour: "#6b7280", dark: "#111827" };
}

export const CATEGORIES = [
  "Greetings & Farewells", "Family & Relationships", "Body & Health",
  "Food & Cooking", "Clothing & Fashion", "Housing & Community",
  "Travel & Direction", "Marketplace & Trade", "Money & Finance",
  "Time & Calendar", "Numbers & Counting", "Colors & Shapes",
  "Animals & Birds", "Plants & Trees", "Farming & Agriculture",
  "Weather & Seasons", "Land & Geography", "Water & Rivers",
  "Emotions & Feelings", "Character & Values", "Religion & Spirituality",
  "Proverbs & Idioms", "Arts & Music", "Sports & Games",
  "Celebrations & Culture", "History & Heritage",
  "Government & Law", "Education & School", "Work & Occupation",
  "War & Conflict", "Media & Communication",
  "Verbs & Actions", "Adjectives & Descriptions",
  "Conjunctions & Prepositions", "Sentence Starters",
  "Mathematics", "Biology", "Chemistry", "Physics",
  "Computer Science", "Engineering", "Medicine & Anatomy",
  "Environment & Ecology", "General",
];

export const STARTER_LANGUAGES = [
  { name: "Tiv", nllb_code: "tiv_Latn" },
  { name: "Yoruba", nllb_code: "yor_Latn" },
  { name: "Hausa", nllb_code: "hau_Latn" },
  { name: "Igbo", nllb_code: "ibo_Latn" },
  { name: "Nigerian Pidgin", nllb_code: "pcm_Latn" },
];

export const SPECIALTIES = new Set(["science", "language"]);
export const MAX_INPUT_CHARS = 450;
export const MAX_CHUNK_CHARS = 400;
export const SIMILARITY_THRESHOLD = 0.56;
export const SHORT_QUERY_THRESHOLD = 0.72;
export const MIN_FUZZY_QUERY_LEN = 3;

const CONTRACTION_MAP = [
  [/\bcan't\b/g, "cannot"],
  [/\bwon't\b/g, "will not"],
  [/\bshan't\b/g, "shall not"],
  [/\bi'm\b/g, "i am"],
  [/\bit's\b/g, "it is"],
  [/\bthat's\b/g, "that is"],
  [/\bwhat's\b/g, "what is"],
  [/\bwho's\b/g, "who is"],
  [/\bwhere's\b/g, "where is"],
  [/\bthere's\b/g, "there is"],
  [/\bhere's\b/g, "here is"],
  [/\blet's\b/g, "let us"],
  [/(\w+)n't\b/g, "$1 not"],
  [/(\w+)'re\b/g, "$1 are"],
  [/(\w+)'ve\b/g, "$1 have"],
  [/(\w+)'ll\b/g, "$1 will"],
];

export function normalizeEnglishText(text) {
  let s = String(text || "")
    .normalize("NFKD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[\u2018\u2019\u201A\u201B`]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .trim()
    .toLowerCase();
  for (const [pattern, replacement] of CONTRACTION_MAP) {
    s = s.replace(pattern, replacement);
  }
  return s
    .replace(/['"]s\b/g, "")
    .replace(/[^\p{L}\p{N}\s_-]/gu, " ")
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
