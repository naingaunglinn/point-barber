import { buildConfig } from './src/config.ts';

// Read by `cap sync` and `cap build`: one configuration per environment, from `APP_ORIGIN` and
// `ANDROID_ENV` (add-android-shell design D1 · D2). A build without `APP_ORIGIN` fails here.
export default buildConfig(process.env);
