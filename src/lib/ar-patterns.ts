// Arabic for text with numbers or names inside, tried in order when ar.ts has no exact match.
// [pattern for the whole English text, Arabic with $1 $2 for the captured parts, or a function making it].
import { ar } from '@/lib/ar';
import { halfName } from '@/lib/names';

type To = string | ((...m: string[]) => string);

const NOUN: Record<string, string> = {
  area: 'منطقة',
  club: 'نادي',
  school: 'مدرسة',
  workplace: 'شغل',
  work: 'شغل',
  'Sahel community': 'مجتمع الساحل',
  community: 'مجتمع',
};
// A place or community name in Arabic when we have it, else as typed.
const arByLower = new Map(Object.entries(ar).map(([k, v]) => [k.toLowerCase(), v]));
const nm = (x: string) => arByLower.get(x.toLowerCase()) ?? halfName(x, true);
const noun = (n: string) => NOUN[n] ?? n;
const NEW: Record<string, string> = { area: 'منطقة جديدة', club: 'نادي جديد', school: 'مدرسة جديدة', workplace: 'مكان شغل جديد', work: 'مكان شغل جديد', 'Sahel community': 'مجتمع ساحل جديد', community: 'مجتمع جديد' };

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DAYS_AR = ['الأحد', 'الاتنين', 'التلات', 'الأربع', 'الخميس', 'الجمعة', 'السبت'];

export const arPatterns: [RegExp, To][] = [
  // Time and distance (format.ts)
  [/^Show (\d+) posts?$/, 'شوف $1 بوست'],
  [/^(\d+) selected$/, '$1 مختارة'],
  [/^Pick (\d+) more$/, 'اختار $1 كمان'],
  [/^(.+) mentioned you in a comment$/, '$1 ذكرك في تعليق'],
  [/^(.+) mentioned you in a post$/, '$1 ذكرك في بوست'],
  [/^Show (\d+) (?:dish|dishes)$/, 'شوف $1 أكلة'],
  [/^Pickup near (.+)$/, (_, a) => `الاستلام قريب من ${nm(a)}`],
  [/^The exact pickup spot is shared once (.+) (?:accepts your order|accepts)\.$/, 'مكان الاستلام بالظبط هيظهر لك لما $1 يقبل الطلب.'],
  [/^in (\d+) min$/, 'بعد $1 دقيقة'],
  [/^in (\d+) h (\d+) min$/, 'بعد $1 س و$2 د'],
  [/^in (\d+) h$/, 'بعد $1 ساعة'],
  [/^Your order from (.+)$/, (_, a) => `طلبك من ${nm(a)}`],
  [/^(\d+) orders in progress$/, '$1 طلبات جارية'],
  [/^(\d+)m$/, '$1د'],
  [/^(\d+)h$/, '$1س'],
  [/^(\d+) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)$/, (_, d, m) => `${d} ${MONTHS_AR[MONTHS.indexOf(m)]}`],
  [/^(Sun|Mon|Tue|Wed|Thu|Fri|Sat)$/, (_, d) => DAYS_AR[DAYS.indexOf(d)]],
  [/^(\d+) km away$/, '$1 كم بعيد'],
  [/^(\d+(?:\.\d)?) km$/, '$1 كم'],
  [/^(\d+) m$/, '$1 م'],
  [/^(\d+) left$/, 'فاضل $1'],
  [/^1 plate$/, 'طبق واحد'],
  [/^(\d+) plates$/, '$1 أطباق'],
  [/^(\d+) stars?$/, '$1 نجوم'],
  [/^1 like$/, 'لايك واحد'],
  [/^(\d+) likes$/, '$1 لايك'],

  [/^EGP ([\d.,]+)$/, '$1 جنيه'],
  [/^Payment sent · EGP ([\d.,]+) by InstaPay$/, 'الدفع اتبعت · $1 جنيه بإنستاباي'],
  [/^Payment received · EGP ([\d.,]+)$/, 'الدفع وصل · $1 جنيه'],

  [/^(.+) away$/, '$1 بعيد'],
  [/^See all (\d+) cooks$/, 'شوف كل الـ $1 طباخ'],
  [/^Nothing on today’s menu in (.+) yet\.$/, (_, c) => `مفيش حاجة في منيو النهاردة في ${nm(c)} لسه.`],
  [/^Today’s menu in (.+)$/, (_, c) => `منيو النهاردة في ${nm(c)}`],
  [/^We got your message and will answer on (.+)\.$/, 'وصلتنا رسالتك وهنرد عليك على $1.'],
  [/^Tell us what happened and we will answer here\.$/, 'قولنا حصل إيه وهنرد عليك هنا.'],
  [/^Tell us what happened and we will answer here, on the email or phone you leave\.$/, 'قولنا حصل إيه وهنرد عليك على الإيميل أو الموبايل اللي هتسيبه.'],
  [/^NOTE FROM (.+)$/, (_, n) => (n === 'YOU' ? 'ملاحظة منك' : `ملاحظة من ${n}`)],
  [/^Cancellation is closed once the order is ready\. If something changed, contact (.+)\.$/, 'الإلغاء بيتقفل لما الطلب يبقى جاهز. لو حاجة اتغيّرت، كلّم $1.'],
  [/^How was (.+)’s meal\?$/, 'أكل $1 كان عامل إزاي؟'],
  [/^Resend code in (\d+:\d\d)$/, 'ابعت الكود تاني بعد $1'],
  [/^Pay (.+) by InstaPay after (.+) accepts\. Nothing is charged in the app\.$/, 'ادفع لـ $1 بإنستاباي بعد ما $2 يقبل. مفيش أي مبلغ بيتخصم من التطبيق.'],
  [/^Say hello to (.+)\. Ask about the dish or agree on pickup here\.$/, 'قول أهلاً لـ $1. اسأل عن الأكلة أو اتفق على الاستلام هنا.'],
  [/^(?:In (.+)\. )?Our team reviews every request\. You can keep going now, and you join as soon as it is approved\.$/, (_, w) => `${w ? `في ${w}. ` : ''}فريقنا بيراجع كل طلب. تقدر تكمّل دلوقتي، وهتنضم أول ما يتوافق عليه.`],

  // Counts
  [/^Comments · (\d+)$/, 'التعليقات · $1'],
  [/^Likes · (\d+)$/, 'اللايكات · $1'],
  [/^Inbox, (\d+) new$/, 'الرسايل، $1 جديدة'],
  [/^(\d+) likes\. See who liked$/, '$1 لايك. شوف مين عمل لايك'],
  [/^#(\d+) Likes · (.+)$/, (_, r, c) => `#${r} في اللايكات · ${nm(c)}`],
  [/^#(\d+) in (.+) · Likes$/, (_, r, c) => `#${r} في ${nm(c)} · لايكات`],
  [/^#(\d+) in (.+)$/, (_, r, c) => `#${r} في ${nm(c)}`],
  [/^TOP COOKS IN (.+)$/i, (_, c) => `أفضل الطباخين في ${nm(c)}`],
  [/^MOST LIKED IN (.+)$/i, (_, c) => `الأكثر لايكات في ${nm(c)}`],
  [/^(.+) · (\d+) likes?$/, (_, h, n) => `${h} · ${n} لايك`],

  // People and blocking
  [/^Block (.+)\?$/, 'تحظر $1؟'],
  [/^Block (.+)$/, 'حظر $1'],
  [/^Report (.+)$/, 'الإبلاغ عن $1'],
  [/^Unblock (.+)$/, 'إلغاء حظر $1'],
  [/^Message (.+)…$/, 'ابعت لـ $1…'],
  [/^Message (.+)$/, 'ابعت لـ $1'],
  [/^Reply to (.+)…$/, 'رد على $1…'],
  [/^Replying to your story: (.+)$/, 'رد على الستوري بتاعتك: $1'],
  [/^(.+) on tabkheen A: (.+)$/, '$1 على tabkheen A: $2'],
  [/^(.+) on tabkheen A (.+)$/, '$1 على tabkheen A $2'],
  [/^(.+) on tabkheen A$/, (_, c) => `${nm(c)} على tabkheen A`],
  [/^(.+)’s signature dish on tabkheen A$/, 'أكلة $1 المميزة على tabkheen A'],
  [/^Thanks! “(.+)” is waiting for approval\.$/, 'شكرًا! «$1» مستني الموافقة.'],

  // Dish and order
  [/^Pickup spot: (.+)\. Show on map$/, 'مكان الاستلام: $1. شوفه على الخريطة'],
  [/^Order a plate of (.+)$/, 'احجز طبق $1'],
  [/^Pickup (.+)$/, 'الاستلام $1'],
  [/^Ready now$/, 'جاهز دلوقتي'],
  [/^Ready now \(earliest\)$/, 'جاهز دلوقتي (الأبكر)'],
  [/^(.+) \(earliest\)$/, '$1 (الأبكر)'],
  [/^Ready (.+)$/, 'جاهز $1'],
  [/^Pick up now today$/, 'استلم دلوقتي'],
  [/^Pick up at (.+) today$/, 'استلم الساعة $1 النهاردة'],
  [/^Note for (.+) \(optional\), e\.g\. less spicy$/, 'ملاحظة لـ $1 (اختياري)، مثلًا: حرّ أقل'],
  [/^Sign up to reserve from (.+)$/, 'سجّل عشان تحجز من $1'],
  [/^Send order to (.+)$/, 'ابعت الحجز لـ $1'],
  [/^(\d+) × (.+) · EGP (\d+)(.*)$/, (_, n, d, p, rest) => `${n} × ${d} · ${p} جنيه${rest.replace(/ · Pickup /, ' · الاستلام ')}`],
  [/^(\d+) × (.+)$/, '$1 × $2'],
  [/^(.+) hasn’t confirmed, so nothing is owed\.$/, '$1 لسه ما أكدش، فمفيش حاجة مستحقة.'],
  [/^(.+) hasn’t marked the payment as sent yet\.$/, '$1 لسه ما علّمش إن الدفع اتبعت.'],
  [/^(.+) says the payment is sent\. Check your InstaPay and confirm\.$/, '$1 بيقول إن الدفع اتبعت. بص على إنستاباي وأكّد.'],
  [/^(.+) says the payment is sent\. Check your InstaPay\.$/, '$1 بيقول إن الدفع اتبعت. بص على إنستاباي.'],
  [/^Waiting for (.+) to confirm it arrived\.$/, 'مستني $1 يأكد إنه وصل.'],
  [/^Waiting for (.+) to confirm the payment$/, 'مستني $1 يأكد الدفع'],
  [/^Waiting for (.+) to pay by InstaPay$/, 'مستني $1 يدفع بإنستاباي'],
  [/^Waiting for (.+) to confirm$/, 'مستني $1 يأكد'],
  [/^(.+) confirmed the payment\. Thank you!$/, '$1 أكّد الدفع. شكرًا ليك!'],
  [/^Send EGP (.+) to (.+) by InstaPay$/, 'ابعت $1 جنيه لـ $2 بإنستاباي'],
  [/^New order from (.+)$/, 'طلب جديد من $1'],
  [/^Tap Mark as ready when it’s done, and (.+) is told right away\.$/, 'دوس «علّم إنه جاهز» لما يخلص، و$1 هيتبلّغ على طول.'],
  [/^Tap Picked up when (.+) collects it\.$/, 'دوس «اتستلم» لما $1 يستلمه.'],
  [/^(.+) cancelled$/, '$1 لغى'],
  [/^Please finish your mobile number \(example: (.+)\) or clear it\.$/, 'لو سمحت كمّل رقم الموبايل (مثلًا: $1) أو امسحه.'],
  [/^You can cancel for free until (.+) confirms\. If there’s no answer by (.+) it cancels itself\.$/, 'تقدر تلغي ببلاش لحد ما $1 يأكد. ولو مفيش رد قبل $2 بيتلغي لوحده.'],
  [/^Accept it if you can cook it in time\. They can still cancel until you mark it ready\. With no answer by (.+) it cancels itself\.$/, 'اقبله لو تقدر تطبخه في الميعاد. هو لسه يقدر يلغي لحد ما تعلّمه جاهز. ولو مفيش رد قبل $1 بيتلغي لوحده.'],
  [/^You can cancel for free until (.+) confirms\.$/, 'تقدر تلغي ببلاش لحد ما $1 يأكد.'],
  [/^(.+) may already be cooking\. Cancel only if you can’t collect it\.$/, '$1 ممكن يكون بدأ يطبخ. الغي بس لو مش هتقدر تستلمه.'],
  [/^(.+) didn’t collect it within 5 hours of the pickup time, so the order was closed\. You keep the payment\.$/, '$1 ما استلمهوش خلال 5 ساعات من ميعاد الاستلام، فالطلب اتقفل. فلوس الطلب من حقك.'],
  [/^(.+) didn’t collect it within 5 hours of the pickup time, so the order was closed\.$/, '$1 ما استلمهوش خلال 5 ساعات من ميعاد الاستلام، فالطلب اتقفل.'],
  [/^Collect it by (.+) or the order closes with no refund\.$/, 'استلمه لحد $1 وإلا الطلب بيتقفل من غير استرجاع.'],
  [/^(.+) didn’t answer in time$/, '$1 ما ردّش في الوقت'],
  [/^(.+) is still waiting$/, '$1 لسه مستني'],
  [/^(.+) · accept or decline it now$/, '$1 · اقبله أو ارفضه دلوقتي'],
  [/^(.+) · no answer from the cook in time, the plates went back$/, '$1 · الطباخ ما ردش في الميعاد، والأطباق رجعت'],
  [/^(.+) · no answer from the cook in time$/, '$1 · الطباخ ما ردش في الميعاد'],
  [/^(.+) · not picked up$/, '$1 · ما اتستلمش'],
  [/^(.+) · not collected, you keep the payment$/, '$1 · ما اتستلمش، فلوس الطلب من حقك'],
  [/^(.+) · not collected, the payment is not refunded$/, '$1 · ما اتستلمش، الفلوس مش هتترد'],
  [/^(.+) · answer or update the order$/, '$1 · ردّ أو حدّث الطلب'],
  [/^Order confirmed by (.+)$/, '$1 أكّد الطلب'],
  [/^(.+) just finished cooking\. Hot and ready for your family’s table\.$/, '$1 لسه خالص طبخ. سخن وجاهز لسفرة عيلتك.'],
  [/^(.+) couldn’t take this order$/, '$1 مقدرش ياخد الطلب ده'],

  // Sign-up and communities
  [/^@(.+) is already taken\. Try one of these:$/, '@$1 مأخوذ. جرّب واحد من دول:'],
  [/^@(.+) is available$/, '@$1 متاح'],
  [/^(.+) \(pending approval\)$/, '$1 (مستني الموافقة)'],
  [/^Choose your (region|governorate) first, then request your (.+)\.$/, (_, r, n) => `اختار ${r === 'region' ? 'المنطقة' : 'المحافظة'} الأول، وبعدين اطلب ${noun(n)}.`],
  [/^Choose a (region|governorate) first$/, (_, r) => `اختار ${r === 'region' ? 'المنطقة' : 'المحافظة'} الأول`],
  [/^Can’t find your (.+)\? Request it$/, (_, n) => `مش لاقي ${noun(n)}؟ اطلبه`],
  [/^Request a new (.+)$/, (_, n) => `اطلب ${NEW[n] ?? noun(n)}`],
  [/^example: (Sheikh Zayed)$/, 'مثلًا: الشيخ زايد'],
  [/^example: (Shooting Club)$/, 'مثلًا: نادي الصيد'],
  [/^Add the (.+)\.$/, 'ضيف $1.'],
  [/^We added you to (.+)$/, 'ضفناك في $1'],
  [/^Your request “(.+)” was matched$/, 'طلبك «$1» اتطابق'],
  [/^Your community “(.+)” was approved$/, 'مجتمعك «$1» اتوافق عليه'],
  [/^Your community request “(.+)” wasn’t approved$/, 'طلب مجتمعك «$1» ما اتوافقش عليه'],
  [/^The pin is still where the map opened\. Search for “(.+)” or move the map to the exact spot\.$/, 'الدبوس لسه في مكانه لما الخريطة اتفتحت. ابحث عن «$1» أو حرّك الخريطة للمكان بالظبط.'],
  [/^We couldn’t upload your photo \((.+)\)\. Check your connection and try again\.$/, 'معرفناش نرفع صورتك ($1). اتأكد من النت وجرّب تاني.'],
  [/^We couldn’t share your post(.*)\. Check your connection and try again\.$/, 'معرفناش ننشر بوستك$1. اتأكد من النت وجرّب تاني.'],
  [/^Search (.+)$/, 'ابحث في $1'],

  // Notifications (notifications.ts)
  [/^(.+) ordered (\d+) × (.+)$/, '$1 حجز $2 × $3'],
  [/^(.+) accepted your order$/, '$1 قبل طلبك'],
  [/^(.+) declined your order$/, '$1 رفض طلبك'],
  [/^Your order from (.+) is ready$/, 'طلبك من $1 جاهز'],
  [/^(.+) · ready for pickup$/, '$1 · جاهز للاستلام'],
  [/^(.+) · confirm it arrived$/, '$1 · أكّد إنه وصل'],
  [/^(.+) cancelled their order$/, '$1 لغى طلبه'],
  [/^How was your order from (.+)\?$/, 'طلبك من $1 كان عامل إزاي؟'],
  [/^(.+) sent the InstaPay payment$/, '$1 بعت الدفع بإنستاباي'],
  [/^(.+) confirmed your payment$/, '$1 أكّد دفعك'],
  [/^(.+) added to today’s menu$/, '$1 ضاف لمنيو النهاردة'],
  // Several people on one line (Notifications). Draft wording: native Arabic review wanted.
  [/^(.+), (.+) and (\d+) others? liked your post$/, '$1 و$2 و$3 تانيين عملوا لايك لبوستك'],
  [/^(.+) and (.+) liked your post$/, '$1 و$2 عملوا لايك لبوستك'],
  [/^(.+), (.+) and (\d+) others? commented on your post$/, '$1 و$2 و$3 تانيين علّقوا على بوستك'],
  [/^(.+) and (.+) commented on your post$/, '$1 و$2 علّقوا على بوستك'],
  [/^(.+), (.+) and (\d+) others? started following you$/, '$1 و$2 و$3 تانيين بدأوا يتابعوك'],
  [/^(.+) and (.+) started following you$/, '$1 و$2 بدأوا يتابعوك'],
  [/^(.+) liked your post$/, '$1 عمل لايك لبوستك'],
  [/^(.+) commented on your post$/, '$1 علّق على بوستك'],
  [/^(.+) replied to your comment$/, '$1 رد على تعليقك'],
  [/^Replying to (.+)$/, (_, a) => `رد على ${nm(a)}`],
  [/^Reply to (.+)…$/, (_, a) => `رد على ${nm(a)}…`],
  [/^View (\d+) repl(?:y|ies)$/, 'شوف $1 رد'],
  [/^(.+) started following you$/, '$1 بدأ يتابعك'],
  [/^tabkheen A updated your order of (.+)$/, 'tabkheen A حدّث طلبك من $1'],
  [/^(Accepted|Cancelled|Declined|Updated): (.+)$/, (_, s, n) => `${{ Accepted: 'اتقبل', Cancelled: 'اتلغى', Declined: 'اترفض', Updated: 'اتحدّث' }[s]}: ${n}`],
  [/^This version of tabkheen A \((.+)\) is no longer supported\. Update the app from the App Store or Google Play to continue\.$/, 'النسخة دي من tabkheen A ($1) مبقتش مدعومة. حدّث التطبيق من App Store أو Google Play عشان تكمّل.'],
  // Payments through tabkheen A
  [/^Send EGP (.+) to tabkheen A’s InstaPay:$/, 'ابعت $1 جنيه لإنستاباي tabkheen A:'],
  [/^Pay within (\d+) minutes? or the order is cancelled\. Then enter the reference number InstaPay gives you\.$/, 'ادفع خلال $1 دقيقة وإلا الطلب هيتلغى. بعدين اكتب رقم المرجع اللي إنستاباي بيدهولك.'],
  [/^Pay within (\d+) minutes? or the order is cancelled\.$/, 'ادفع خلال $1 دقيقة وإلا الطلب هيتلغى.'],
  [/^(.+) accepted\. Pay within (\d+) minutes? or the order is cancelled\.$/, '$1 قبل الطلب. ادفع خلال $2 دقيقة وإلا الطلب هيتلغى.'],
  [/^tabkheen A is checking your payment(?: \(reference (.+)\))?\. This usually takes a few minutes\. You’ll be told when it’s confirmed\.$/, (_, ref) => `tabkheen A بيراجع دفعك${ref ? ` (المرجع ${ref})` : ''}. بياخد كام دقيقة عادةً. هنبلّغك لما يتأكد.`],
  [/^Tell (.+) this code when you collect your order\.$/, 'قول لـ $1 الكود ده لما تستلم طلبك.'],
  [/^Ask (.+) for the 4-digit code in their app, then enter it here\.$/, 'اسأل $1 عن الكود المكوّن من 4 أرقام في تطبيقه، وبعدين اكتبه هنا.'],
  [/^That code isn’t right\. Check it with (.+)\.$/, 'الكود ده مش صح. اتأكد منه مع $1.'],
  [/^Waiting for (.+) to pay$/, 'مستني $1 يدفع'],
  [/^(.+) has 20 minutes to pay\. Start cooking once the payment is confirmed\.$/, '$1 معاه 20 دقيقة يدفع. ابدأ الطبخ لما الدفع يتأكد.'],
  [/^(.+) paid\. tabkheen A is checking it\. You’ll be told when you can start\.$/, '$1 دفع. tabkheen A بيراجعه. هنبلّغك لما تقدر تبدأ.'],
  [/^Waiting for (.+) to pay\. Start cooking once the payment is confirmed\.$/, 'مستني $1 يدفع. ابدأ الطبخ لما الدفع يتأكد.'],
  [/^You can cook this order\. Tap Mark as ready when it’s done, and (.+) is told right away\.$/, 'تقدر تطبخ الطلب. دوس «علّم إنه جاهز» لما يخلص، و$1 هيتبلّغ على طول.'],
  [/^(.+) is preparing your order\. You’ll be told when it’s ready\.$/, '$1 بيجهّز طلبك. هنبلّغك لما يبقى جاهز.'],
  [/^(.+) didn’t pay in time\. The plates went back on your menu\.$/, '$1 ما دفعش في الوقت. الأطباق رجعت للمنيو بتاعتك.'],
  [/^(.+)’s payment is confirmed$/, 'دفع $1 اتأكد'],
  [/^(.+) · your pickup code is in the order$/, '$1 · كود الاستلام جوه الطلب'],
  [/^(.+) · you can start cooking$/, '$1 · تقدر تبدأ الطبخ'],
  [/^(.+) · no payment within 20 minutes, the plates went back$/, '$1 · محدش دفع خلال 20 دقيقة، والأطباق رجعت'],
  [/^(.+) · check the reference and try again$/, '$1 · راجع رقم المرجع وجرّب تاني'],
  [/^Pay tabkheen A by InstaPay after (.+) accepts\. You have 20 minutes to pay\.$/, 'ادفع لـ tabkheen A بإنستاباي بعد ما $1 يقبل. معاك 20 دقيقة تدفع.'],
  [/^(.+) paid\. tabkheen A is checking it\.$/, '$1 دفع. tabkheen A بيراجعه.'],
];

// Units and AM/PM inside any text: "3:30 PM" -> "3:30 م", "350 m" -> "350 م".
export function localizeUnits(text: string): string {
  return text
    .replace(/(\d) AM\b/g, '$1 ص')
    .replace(/(\d) PM\b/g, '$1 م')
    .replace(/(\d) km\b/g, '$1 كم')
    .replace(/(\d) m\b/g, '$1 م');
}
