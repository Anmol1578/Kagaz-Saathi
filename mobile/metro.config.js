const { getDefaultConfig } = require("expo/metro-config");

const config = getDefaultConfig(__dirname);
config.resolver.unstable_enablePackageExports = true;
// Prefer CommonJS ("require") over ESM ("import") so dependencies like @clerk/react
// don't pull in .mjs files containing `import.meta` on classic Expo Web scripts.
config.resolver.unstable_conditionNames = ["require", "react-native", "default"];

module.exports = config;
