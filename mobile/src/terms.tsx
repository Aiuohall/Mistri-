import { StyleSheet, Text, View } from 'react-native';
import { useAppLocale } from './i18n/app-locale';
import type { AppLanguage } from './i18n/translations';
import { palette, styles } from './ui';

/** Change this date whenever the wording below changes. The server stores it with each agreement. */
export const TERMS_VERSION = '2026-12-26';

export type TermsRole = 'customer' | 'mechanic';
type Section = { title: string; items: string[] };

const sections: Record<AppLanguage, Record<'shared' | 'violations' | TermsRole, Section>> = {
  en: {
    shared: {
      title: 'For everyone',
      items: [
        'Mistri connects vehicle owners with mechanics. The mechanic, not Mistri, does the repair and is responsible for the work.',
        'Give your real name, phone number and details, and keep them correct. Do not share your account.',
        'Treat the other person with respect. Threats, harassment, fraud and unsafe behaviour are not allowed.',
        'Do not cancel a job in the app in order to finish it or pay for it outside Mistri.',
        'Mistri keeps records of requests, locations during jobs, messages, cancellations and payments. Support staff may check them and phone you about a problem.',
        'In an emergency, call 999 first.',
      ],
    },
    customer: {
      title: 'For vehicle owners',
      items: [
        'Request help only when you need it, and give the correct pickup location and problem.',
        'Agree on the price before the work starts, and pay the mechanic the agreed amount when it is done.',
        'If you cancel after a mechanic accepts, give the true reason.',
        'If a mechanic asks you to cancel and pay outside the app, tell Mistri.',
      ],
    },
    mechanic: {
      title: 'For mechanics',
      items: [
        'Give true identity, workshop and experience details. Mistri may check them before you can take jobs.',
        'Accept only jobs you can do, go to the customer promptly, and work safely and honestly.',
        'Agree on the price before starting. Do not ask for more than the agreed price without the customer’s consent.',
        'When commission applies to a job, you pay it. Do not avoid it by asking a customer to cancel.',
        'While you are online, Mistri shares your location, even when the app is in the background.',
        'Use a customer’s phone number and location only for their job.',
      ],
    },
    violations: {
      title: 'Breaking these terms',
      items: [
        'If there is recorded evidence that you broke these terms, Mistri may warn you, charge a penalty, suspend your account or ban it for life.',
        'We will tell you the reason and the amount of any penalty, and you can explain your side to support before a final decision.',
        'We may suspend an account immediately if someone’s safety is at risk.',
        'A banned person may not open another account. An account cannot be deleted while a penalty or review is open.',
      ],
    },
  },
  bn: {
    shared: {
      title: 'সবার জন্য',
      items: [
        'মিস্ত্রি অ্যাপ যানবাহনের মালিক ও মিস্ত্রির মধ্যে যোগাযোগ করিয়ে দেয়। মেরামতের কাজ করেন মিস্ত্রি নিজে, এবং কাজের দায়িত্বও তাঁর, অ্যাপের নয়।',
        'আপনার আসল নাম, ফোন নম্বর ও তথ্য দিন এবং সঠিক রাখুন। নিজের অ্যাকাউন্ট অন্যকে ব্যবহার করতে দেবেন না।',
        'অন্যের সঙ্গে সম্মানজনক আচরণ করুন। হুমকি, হয়রানি, প্রতারণা ও অনিরাপদ আচরণ নিষিদ্ধ।',
        'অ্যাপের বাইরে কাজ শেষ করা বা টাকা দেওয়ার উদ্দেশ্যে অ্যাপে কাজ বাতিল করবেন না।',
        'মিস্ত্রি অ্যাপ অনুরোধ, কাজের সময়ের অবস্থান, বার্তা, বাতিল ও পেমেন্টের রেকর্ড রাখে। সমস্যা হলে সহায়তা দল এগুলো দেখতে এবং আপনাকে ফোন করতে পারে।',
        'জরুরি অবস্থায় আগে ৯৯৯ নম্বরে ফোন করুন।',
      ],
    },
    customer: {
      title: 'যানবাহনের মালিকদের জন্য',
      items: [
        'শুধু প্রয়োজন হলেই সাহায্যের অনুরোধ করুন এবং সঠিক অবস্থান ও সমস্যা জানান।',
        'কাজ শুরুর আগে দাম ঠিক করুন এবং কাজ শেষে মিস্ত্রিকে সেই টাকা দিন।',
        'মিস্ত্রি কাজ গ্রহণের পর বাতিল করলে সত্যিকারের কারণ জানান।',
        'কোনো মিস্ত্রি বাতিল করে অ্যাপের বাইরে টাকা দিতে বললে আমাদের জানান।',
      ],
    },
    mechanic: {
      title: 'মিস্ত্রিদের জন্য',
      items: [
        'পরিচয়, গ্যারেজ ও অভিজ্ঞতার সত্য তথ্য দিন। কাজ নেওয়ার আগে এসব তথ্য যাচাই করা হতে পারে।',
        'যে কাজ পারবেন শুধু সেটিই গ্রহণ করুন, দ্রুত গ্রাহকের কাছে যান এবং নিরাপদে ও সততার সঙ্গে কাজ করুন।',
        'কাজ শুরুর আগে দাম ঠিক করুন। গ্রাহকের সম্মতি ছাড়া ঠিক করা দামের বেশি চাইবেন না।',
        'কোনো কাজে কমিশন প্রযোজ্য হলে তা আপনি দেবেন। কমিশন এড়াতে গ্রাহককে বাতিল করতে বলবেন না।',
        'অনলাইনে থাকাকালীন অ্যাপ ব্যাকগ্রাউন্ডে থাকলেও আপনার অবস্থান শেয়ার করা হয়।',
        'গ্রাহকের ফোন নম্বর ও অবস্থান শুধু তাঁর কাজের জন্যই ব্যবহার করুন।',
      ],
    },
    violations: {
      title: 'শর্ত ভঙ্গ করলে',
      items: [
        'শর্ত ভঙ্গের রেকর্ড করা প্রমাণ থাকলে আপনাকে সতর্ক করা, জরিমানা করা, অ্যাকাউন্ট স্থগিত করা বা আজীবনের জন্য নিষিদ্ধ করা হতে পারে।',
        'আমরা কারণ ও জরিমানার পরিমাণ জানাব। চূড়ান্ত সিদ্ধান্তের আগে আপনি সহায়তা দলকে নিজের কথা বলতে পারবেন।',
        'কারও নিরাপত্তা ঝুঁকিতে থাকলে আমরা সঙ্গে সঙ্গে অ্যাকাউন্ট স্থগিত করতে পারি।',
        'নিষিদ্ধ ব্যক্তি নতুন অ্যাকাউন্ট খুলতে পারবেন না। জরিমানা বা পর্যালোচনা চলমান থাকলে অ্যাকাউন্ট মোছা যাবে না।',
      ],
    },
  },
};

export function TermsText({ role }: { role: TermsRole }) {
  const { language } = useAppLocale();
  const copy = sections[language];
  return (
    <View style={termsStyles.wrap}>
      {[copy.shared, copy[role], copy.violations].map((section) => (
        <View
          key={section.title}
          style={[termsStyles.section, section === copy.violations && termsStyles.warning]}
        >
          <Text accessibilityRole="header" style={termsStyles.title}>
            {section.title}
          </Text>
          {section.items.map((item) => (
            <View key={item} style={termsStyles.item}>
              <Text style={styles.bodyText}>•</Text>
              <Text style={[styles.bodyText, termsStyles.itemText]}>{item}</Text>
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

const termsStyles = StyleSheet.create({
  wrap: { gap: 18 },
  section: { gap: 8 },
  warning: {
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: palette.warningBorder,
    backgroundColor: palette.warningSoft,
  },
  title: { fontSize: 16, fontWeight: '800', color: palette.text },
  item: { flexDirection: 'row', gap: 8 },
  itemText: { flex: 1 },
});
