/* =========================================================
   `language` namespace — the first-run language chooser and Settings → Language.

   ⚠ Arabic and Sorani are DRAFTS for native-speaker proofreading. Nothing here is reviewed yet; the localization
     brief does not let a draft ship as final copy. The language's OWN names (English · العربية · کوردی (سۆرانی))
     are not here: they come from the registry (i18n/core/locales.ts) and are shown in their own script in every
     interface language.

   The app's name inside a sentence is passed as {{app}} (shared/lib/brand.ts `appNameFor`), so the brand is
   written once.
   ========================================================= */
export const languageEn = {
  chooser: {
    title: 'Choose your language',
    hint: 'You can change this later in Settings.',
    continue: 'Continue',
    listLabel: 'Languages',
  },
  /* A language's name in the interface language — the line under its own-script name. */
  name: { en: 'English', ar: 'Arabic', ckb: 'Kurdish (Sorani)' },
  settings: {
    title: 'Language',
    group: 'App language',
    rtl: 'right-to-left',
    footer: 'Topics, schools of thought and the policy documents are shown in this language where a translation exists, and in English where one doesn’t. Some parts of the app are still in English while translation is completed.',
    saveFailed: 'Could not change the language.',
    loadFailed: 'Your saved language could not be loaded, so this screen is showing a default. Choosing one now would overwrite what is stored.',
    rtlTitle: 'The layout now reads right to left',
    rtlBody: 'Rows, arrows and swipes have mirrored. Your own posts and messages keep their own direction: an English sentence stays left-aligned inside a right-to-left interface, and the other way round.',
    nativeOffTitle: 'Deeper mirroring needs a restart',
    nativeOffBody: 'A few system pieces, such as the keyboard’s return key and some system dialogs, only mirror after the app is fully restarted. Everything {{app}} draws is already mirrored.',
    nativeOffAction: 'Mirror everything and restart',
    nativeOnTitle: 'System mirroring is on',
    nativeOnBody: 'System components mirror along with the app.',
    nativeOnAction: 'Turn it off',
    nativeStaleTitle: 'System mirroring is still on',
    nativeStaleBody: 'You are using a left-to-right language, but the system is still mirrored from an earlier choice. Turning it off needs a restart.',
    mirrorOnTitle: 'Mirror the whole app?',
    mirrorOffTitle: 'Stop mirroring the system?',
    mirrorMessage: 'This changes how the app is laid out at the system level, so it only takes effect after you close and reopen {{app}}. Nothing you have saved is affected.',
    apply: 'Apply',
    reopen: 'Close and reopen {{app}} for the change to take effect.',
    alreadySet: 'Already set that way.',
  },
} as const

export const languageAr = {
  chooser: {
    title: 'اختر لغتك',
    hint: 'يمكنك تغييرها لاحقًا من الإعدادات.',
    continue: 'متابعة',
    listLabel: 'اللغات',
  },
  name: { en: 'الإنجليزية', ar: 'العربية', ckb: 'الكردية (السورانية)' },
  settings: {
    title: 'اللغة',
    group: 'لغة التطبيق',
    rtl: 'من اليمين إلى اليسار',
    footer: 'تُعرض المواضيع والمذاهب ووثائق السياسات بهذه اللغة عند توفر ترجمة، وبالإنجليزية عند عدم توفرها. ما زالت بعض أجزاء التطبيق بالإنجليزية إلى أن تكتمل الترجمة.',
    saveFailed: 'تعذّر تغيير اللغة.',
    loadFailed: 'تعذّر تحميل لغتك المحفوظة، لذلك تعرض هذه الشاشة القيمة الافتراضية. اختيار لغة الآن سيستبدل ما هو محفوظ.',
    rtlTitle: 'أصبح التخطيط من اليمين إلى اليسار',
    rtlBody: 'انعكست الصفوف والأسهم وحركات السحب. منشوراتك ورسائلك تحتفظ باتجاهها: الجملة الإنجليزية تبقى محاذية لليسار داخل واجهة من اليمين إلى اليسار، والعكس صحيح.',
    nativeOffTitle: 'الانعكاس الكامل يحتاج إلى إعادة تشغيل',
    nativeOffBody: 'بعض عناصر النظام، مثل زر الإدخال في لوحة المفاتيح وبعض مربعات الحوار، لا تنعكس إلا بعد إعادة تشغيل التطبيق كليًا. كل ما يرسمه {{app}} منعكس بالفعل.',
    nativeOffAction: 'اعكس كل شيء وأعد التشغيل',
    nativeOnTitle: 'انعكاس عناصر النظام مفعّل',
    nativeOnBody: 'عناصر النظام تنعكس مع التطبيق.',
    nativeOnAction: 'إيقافه',
    nativeStaleTitle: 'انعكاس عناصر النظام ما زال مفعّلًا',
    nativeStaleBody: 'أنت تستخدم لغة تُكتب من اليسار إلى اليمين، لكن النظام ما زال معكوسًا من اختيار سابق. إيقافه يحتاج إلى إعادة تشغيل.',
    mirrorOnTitle: 'عكس التطبيق كله؟',
    mirrorOffTitle: 'إيقاف عكس عناصر النظام؟',
    mirrorMessage: 'يغيّر هذا طريقة تخطيط التطبيق على مستوى النظام، ولا يسري إلا بعد إغلاق {{app}} وفتحه من جديد. لن يتأثر أي شيء حفظته.',
    apply: 'تطبيق',
    reopen: 'أغلق {{app}} وافتحه من جديد ليسري التغيير.',
    alreadySet: 'الإعداد على هذا النحو بالفعل.',
  },
}

export const languageCkb = {
  chooser: {
    title: 'زمانەکەت هەڵبژێرە',
    hint: 'دواتر دەتوانیت لە ڕێکخستنەکان بیگۆڕیت.',
    continue: 'بەردەوامبە',
    listLabel: 'زمانەکان',
  },
  name: { en: 'ئینگلیزی', ar: 'عەرەبی', ckb: 'کوردی (سۆرانی)' },
  settings: {
    title: 'زمان',
    group: 'زمانی ئەپ',
    rtl: 'ڕاست بۆ چەپ',
    footer: 'بابەتەکان، مەزهەبەکان و بەڵگەنامەکانی سیاسەت بەم زمانە پیشان دەدرێن ئەگەر وەرگێڕان هەبێت، ئەگەر نا بە ئینگلیزی. هێشتا هەندێک بەشی ئەپەکە بە ئینگلیزییە تا وەرگێڕان تەواو دەبێت.',
    saveFailed: 'نەتوانرا زمان بگۆڕدرێت.',
    loadFailed: 'زمانە پاشەکەوتکراوەکەت بار نەکرا، بۆیە ئەم شاشەیە بنەڕەتییەکە پیشان دەدات. هەڵبژاردنی زمانێک لە ئێستادا ئەوەی پاشەکەوت کراوە دەگۆڕێت.',
    rtlTitle: 'ئێستا ڕووکارەکە لە ڕاستەوە بۆ چەپ دەخوێنرێتەوە',
    rtlBody: 'ڕیزەکان، تیرەکان و جووڵەی ڕاکێشان پێچەوانە بوونەتەوە. پۆست و نامەکانت ئاراستەی خۆیان دەپارێزن: ڕستەیەکی ئینگلیزی لەناو ڕووکارێکی ڕاست بۆ چەپدا لە چەپەوە دەمێنێتەوە، و بە پێچەوانەشەوە.',
    nativeOffTitle: 'پێچەوانەکردنەوەی تەواو پێویستی بە دووبارە کردنەوەی ئەپەکەیە',
    nativeOffBody: 'هەندێک بەشی سیستەم، وەک دوگمەی گەڕانەوەی تەختەکلیل و هەندێک دیالۆگی سیستەم، تەنها دوای داخستن و کردنەوەی تەواوی ئەپەکە پێچەوانە دەبنەوە. هەرچی {{app}} خۆی دەیکێشێت پێشتر پێچەوانە کراوەتەوە.',
    nativeOffAction: 'هەموو شتێک پێچەوانە بکەرەوە و دووبارە بیکەرەوە',
    nativeOnTitle: 'پێچەوانەکردنەوەی سیستەم چالاکە',
    nativeOnBody: 'بەشەکانی سیستەم لەگەڵ ئەپەکە پێچەوانە دەبنەوە.',
    nativeOnAction: 'بیکوژێنەوە',
    nativeStaleTitle: 'پێچەوانەکردنەوەی سیستەم هێشتا چالاکە',
    nativeStaleBody: 'تۆ زمانێکی چەپ بۆ ڕاست بەکاردەهێنیت، بەڵام سیستەمەکە هێشتا لە هەڵبژاردنێکی پێشووەوە پێچەوانەیە. کوژاندنەوەی پێویستی بە دووبارە کردنەوەی ئەپەکەیە.',
    mirrorOnTitle: 'هەموو ئەپەکە پێچەوانە بکرێتەوە؟',
    mirrorOffTitle: 'پێچەوانەکردنەوەی سیستەم بوەستێنرێت؟',
    mirrorMessage: 'ئەمە شێوازی ڕیزکردنی ئەپەکە لە ئاستی سیستەمدا دەگۆڕێت، بۆیە تەنها دوای داخستن و کردنەوەی {{app}} کار دەکات. هیچ شتێکی پاشەکەوتکراوت کاریگەری لەسەر نابێت.',
    apply: 'جێبەجێکردن',
    reopen: '{{app}} دابخە و دووبارە بیکەرەوە تا گۆڕانکارییەکە کار بکات.',
    alreadySet: 'پێشتر بەم شێوەیە دانراوە.',
  },
}
