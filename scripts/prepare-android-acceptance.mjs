import fs from 'node:fs';
import path from 'node:path';

const project=path.resolve('android/app');
const revision=process.argv[2];
if(!['101','102'].includes(revision))throw Error('Expected a QA version code (101 or 102)');
const update=(relative,pattern,replacement)=>{
 const file=path.join(project,relative),source=fs.readFileSync(file,'utf8');
 if(!pattern.test(source))throw Error('Unexpected generated Android project: '+relative);
 fs.writeFileSync(file,source.replace(pattern,replacement));
};
const java='src/main/java/mr/nataiji/app/';
update('build.gradle',/applicationId "mr\.nataiji\.app"/,'applicationId "mr.nataiji.app.qa"');
update('build.gradle',/versionCode \d+/,'versionCode '+revision);
update('build.gradle',/versionName "[^"]+"/,'versionName "acceptance-'+revision+'"');
update('src/main/res/values/strings.xml',/<string name="app_name">[^<]+<\/string>/,'<string name="app_name">Nataiji QA</string>');
update('src/main/res/values/strings.xml',/<string name="title_activity_main">[^<]+<\/string>/,'<string name="title_activity_main">Nataiji QA</string>');
update('src/main/AndroidManifest.xml',/<application\s/,'<application android:usesCleartextTraffic="true" ');
if(revision==='101')update(java+'MainActivity.java',/https:\/\/nataiji\.onrender\.com\//,'http://127.0.0.1:3222/');
update(java+'MainActivity.java',/super\.onCreate\(savedInstanceState\);/,'super.onCreate(savedInstanceState);\n        android.webkit.WebView.setWebContentsDebuggingEnabled(true);');
update(java+'NataijiOfflineWebViewClient.java',/HOST = "nataiji\.onrender\.com"/,'HOST = "127.0.0.1"');
update(java+'NataijiOfflineWebViewClient.java',/!"https"\.equalsIgnoreCase\(uri\.getScheme\(\)\)/,'!"http".equalsIgnoreCase(uri.getScheme()) || uri.getPort() != 3222');

const file=path.join(project,'src/main/assets/capacitor.config.json');
const config=JSON.parse(fs.readFileSync(file,'utf8'));
if(config.appId!=='mr.nataiji.app')throw Error('Use a freshly generated Capacitor project');
config.appId='mr.nataiji.app.qa';
config.appName='Nataiji QA';
config.server={url:'http://127.0.0.1:3222',cleartext:true,allowNavigation:['127.0.0.1']};
fs.writeFileSync(file,JSON.stringify(config,null,2)+'\n');
console.log('Prepared side-by-side Nataiji QA APK. Requests use loopback only.');
