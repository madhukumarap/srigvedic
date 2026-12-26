// The pinned Razorpay 2.x Android library declares its package only in AndroidManifest.
// Supply its namespace at Gradle configuration time for Android Gradle Plugin 8+.
const { withProjectBuildGradle } = require('expo/config-plugins');
module.exports = function withRazorpayAndroid(config) {
  return withProjectBuildGradle(config, (config) => {
    const gradle = config.modResults;
    if (gradle.language !== 'groovy') throw Error('Expected Expo Android Groovy build.gradle');
    const marker = '// Sri G Vedic Razorpay namespace';
    if (!gradle.contents.includes(marker))
      gradle.contents +=
        '\n' +
        marker +
        `
subprojects { sub ->
    if (sub.name == 'react-native-razorpay') {
        sub.pluginManager.withPlugin('com.android.library') {
            if (!sub.android.namespace) sub.android.namespace = 'com.razorpay.rn'
        }
    }
}
`;
    return config;
  });
};
