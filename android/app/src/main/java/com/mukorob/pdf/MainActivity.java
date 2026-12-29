package com.mukorob.pdf;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.ClipData;
import androidx.core.content.FileProvider;
import java.io.File;
import java.io.FileOutputStream;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import androidx.webkit.WebViewAssetLoader;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import androidx.webkit.JavaScriptReplyProxy;
import android.util.Base64;
import java.io.OutputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;
import java.io.InputStream;
import java.util.Collections;
import java.util.UUID;

public final class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final int PICK_FILE = 6001;
    private static final int GRANT_CAMERA = 6002;
    private static final int SAVE_FILE = 6003;
    private final ExecutorService writer=Executors.newSingleThreadExecutor();
    private JavaScriptReplyProxy saveReply;
    private OutputStream output;
    private File outgoing;
    // Keep the receiver's read grant usable while its app processes the attachment.
    private void pruneShares(){
        File[] folders=new File(getCacheDir(),"outgoing-pdfs").listFiles();
        if(folders==null)return;
        long cutoff=System.currentTimeMillis()-86400000L;
        for(File folder:folders){
            if(folder.lastModified()>=cutoff)continue;
            File[] files=folder.listFiles();
            if(files!=null)for(File file:files)file.delete();
            folder.delete();
        }
    }
    private void openShareSheet(){
        if(outgoing==null||isFinishing()||isDestroyed()||saveReply==null)return;
        try{
            Uri attachment=FileProvider.getUriForFile(this,getPackageName()+".shares",outgoing);
            Intent send=new Intent(Intent.ACTION_SEND).setType("application/pdf")
                .putExtra(Intent.EXTRA_STREAM,attachment)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            send.setClipData(ClipData.newUri(getContentResolver(),"PDF",attachment));
            startActivity(Intent.createChooser(send,"Share PDF"));
            finishSave("shared");
        }catch(Exception e){finishSave("error");}
    }
    private long remaining;
    private boolean waitingForChunk;
    private WebView web;
    private WebViewAssetLoader assetLoader;
    private ValueCallback<Uri[]> fileCallback;
    private PermissionRequest cameraRequest;
    private Uri openUri;
    private String openToken;
    private String openName = "Document.pdf";
    private boolean pageReady;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        writer.execute(this::pruneShares);
        assetLoader = new WebViewAssetLoader.Builder()
            .addPathHandler("/assets/",new WebViewAssetLoader.AssetsPathHandler(this)).build();
        web = new WebView(this);
        setContentView(web);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        if(WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)){
            WebViewCompat.addWebMessageListener(web,"MukorobSave",Collections.singleton("https://"+HOST),
                (view,message,origin,mainFrame,reply)->{
                    if(mainFrame && message.getData()!=null)saveMessage(reply,message.getData());
                });
        }
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view,WebResourceRequest req){
                Uri uri=req.getUrl();
                if("https".equals(uri.getScheme()) && HOST.equals(uri.getHost()))return false;
                if(req.isForMainFrame() && req.hasGesture() && "https".equals(uri.getScheme())
                    && ("chatgpt.com".equals(uri.getHost())||"github.com".equals(uri.getHost())||"btenamibia.github.io".equals(uri.getHost()))){
                    try{startActivity(new Intent(Intent.ACTION_VIEW,uri));}catch(Exception ignored){}
                }
                return true;
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view,WebResourceRequest request) {
                Uri url=request.getUrl();
                if("https".equals(url.getScheme()) && HOST.equals(url.getHost())) {
                    if(url.getPath()!=null && url.getPath().startsWith("/native/document/")) {
                        if(openUri!=null && url.getPath().equals("/native/document/"+openToken)) {
                            try {
                                InputStream input=getContentResolver().openInputStream(openUri);
                                if(input!=null){
                                    WebResourceResponse response=new WebResourceResponse("application/pdf",null,input);
                                    response.setResponseHeaders(Collections.singletonMap("Cache-Control","no-store"));
                                    return response;
                                }
                            } catch(Exception ignored) {}
                        }
                        return new WebResourceResponse("text/plain","UTF-8",404,"Not Found",Collections.emptyMap(),
                            new java.io.ByteArrayInputStream(new byte[0]));
                    }
                    WebResourceResponse local=assetLoader.shouldInterceptRequest(url);
                    if(local!=null && url.getPath()!=null && url.getPath().endsWith(".mjs"))local.setMimeType("text/javascript");
                    return local;
                }
                return null;
            }
            @Override public void onPageFinished(WebView view,String url) {
                pageReady=true;
                deliverPdf();
            }
        });
        web.setWebChromeClient(new WebChromeClient(){
            @Override public boolean onShowFileChooser(WebView v,ValueCallback<Uri[]> callback,FileChooserParams params) {
                if(fileCallback!=null)fileCallback.onReceiveValue(null);
                fileCallback=callback;
                Intent picker=new Intent(Intent.ACTION_OPEN_DOCUMENT);
                picker.addCategory(Intent.CATEGORY_OPENABLE);
                picker.setType("*/*");
                String[] accepted=params.getAcceptTypes();
                if(accepted!=null && accepted.length>0 && accepted[0]!=null && accepted[0].contains("/")){
                    picker.putExtra(Intent.EXTRA_MIME_TYPES,accepted);
                }
                picker.putExtra(Intent.EXTRA_ALLOW_MULTIPLE,params.getMode()==FileChooserParams.MODE_OPEN_MULTIPLE);
                try{startActivityForResult(picker,PICK_FILE);}catch(Exception e){fileCallback=null;callback.onReceiveValue(null);return false;}
                return true;
            }
            @Override public void onPermissionRequest(PermissionRequest request){
                boolean camera=false;
                for(String r:request.getResources()) if(PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r))camera=true;
                if(!camera || !HOST.equals(request.getOrigin().getHost())){request.deny();return;}
                if(checkSelfPermission(Manifest.permission.CAMERA)==PackageManager.PERMISSION_GRANTED)
                    request.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
                else{
                    cameraRequest=request;
                    requestPermissions(new String[]{Manifest.permission.CAMERA},GRANT_CAMERA);
                }
            }
        });
        handleIntent(getIntent());
        web.loadUrl("https://"+HOST+"/assets/app/index.html");
    }

    @Override protected void onNewIntent(Intent intent){
        super.onNewIntent(intent);
        setIntent(intent);
        handleIntent(intent);
    }
    private void handleIntent(Intent intent){
        if(intent==null || !Intent.ACTION_VIEW.equals(intent.getAction()))return;
        Uri uri=intent.getData();
        if(uri==null)return;
        if(!"content".equals(uri.getScheme())&&!"file".equals(uri.getScheme()))return;
        String type=intent.getType();
        if(type!=null && !"application/pdf".equalsIgnoreCase(type))return;
        openUri=uri;
        openToken=UUID.randomUUID().toString();
        openName=readDisplayName(uri);
        deliverPdf();
    }
    private String readDisplayName(Uri uri){
        try(Cursor c=getContentResolver().query(uri,new String[]{OpenableColumns.DISPLAY_NAME},null,null,null)){
            if(c!=null && c.moveToFirst()){
                String name=c.getString(0);
                if(name!=null && !name.isEmpty())return name;
            }
        }catch(Exception ignored){}
        String name=uri.getLastPathSegment();
        return name==null || name.isEmpty()?"Document.pdf":name;
    }
    private void deliverPdf(){
        if(!pageReady||web==null||openUri==null)return;
        String payload="{url:"+JSONObject.quote("/native/document/"+openToken)+",name:"+JSONObject.quote(openName)+"}";
        web.evaluateJavascript("window.__mukorobNativeLaunch="+payload+";window.dispatchEvent(new Event('mukorob-native-pdf'));",null);
    }
    // Only the app's own top-level asset origin can request the system save picker.
    // Acknowledge one chunk at a time, after it has been written off the UI thread.
    private void finishSave(String result){
        JavaScriptReplyProxy reply=saveReply;
        saveReply=null; waitingForChunk=false;
        File temp=outgoing;outgoing=null;
        OutputStream stream=output;output=null;
        if(stream!=null)writer.execute(()->{try{stream.close();}catch(Exception ignored){}});
        if(temp!=null&&!"shared".equals(result))writer.execute(()->{temp.delete();temp.getParentFile().delete();});
        if(reply!=null && !isDestroyed())reply.postMessage(result);
    }
    private void requestChunk(){
        if(saveReply!=null){waitingForChunk=true;saveReply.postMessage("next");}
    }
    private void saveMessage(JavaScriptReplyProxy reply,String data){
        if(data.startsWith("{")){
            if(saveReply!=null){reply.postMessage("busy");return;}
            saveReply=reply;
            try{
                JSONObject spec=new JSONObject(data);
                remaining=spec.getLong("size");
                if(remaining<=0||remaining>536870912L)throw new IllegalArgumentException();
                String file=spec.getString("name").replaceAll("[^a-zA-Z0-9._ ()-]","_");
                String mime=spec.getString("mime");
                String suffix="application/pdf".equals(mime)?".pdf":"text/csv".equals(mime)?".csv":"application/json".equals(mime)?".json":"";
                switch(mime) {
                    case "application/vnd.openxmlformats-officedocument.wordprocessingml.document": suffix=".docx";break;
                    case "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": suffix=".xlsx";break;
                    case "application/vnd.openxmlformats-officedocument.presentationml.presentation": suffix=".pptx";break;
                    case "application/zip": suffix=".zip";break;
                    case "text/html": suffix=".html";break;
                    case "text/plain": suffix=".txt";break;
                }
                if(suffix.isEmpty())throw new IllegalArgumentException();
                if(!file.toLowerCase(java.util.Locale.ROOT).endsWith(suffix))file+=suffix;
                if(spec.optBoolean("share",false)){
                    if(!"application/pdf".equals(mime)||file.length()>200)throw new IllegalArgumentException();
                    File folder=new File(new File(getCacheDir(),"outgoing-pdfs"),UUID.randomUUID().toString());
                    File attachment=new File(folder,file);
                    outgoing=attachment;
                    writer.execute(()->{
                        try{
                            pruneShares();
                            if(!folder.mkdirs())throw new IllegalStateException();
                            FileOutputStream dest=new FileOutputStream(attachment);
                            runOnUiThread(()->{
                                if(saveReply!=reply||outgoing!=attachment){
                                    try{dest.close();}catch(Exception ignored){}attachment.delete();return;
                                }
                                output=dest;requestChunk();
                            });
                        }catch(Exception e){runOnUiThread(()->{if(saveReply==reply)finishSave("error");});}
                    });
                    return;
                }
                Intent picker=new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                    .setType(mime).putExtra(Intent.EXTRA_TITLE,file);
                startActivityForResult(picker,SAVE_FILE);
            }catch(Exception e){finishSave("error");}
            return;
        }
        if(!waitingForChunk||output==null)return;
        if("cancel".equals(data)){finishSave("cancelled");return;}
        waitingForChunk=false;
        OutputStream stream=output;
        writer.execute(()->{
            try{
                if(data.length()>180000)throw new IllegalArgumentException();
                byte[] bytes=Base64.decode(data,Base64.NO_WRAP);
                if(bytes.length==0||bytes.length>remaining)throw new IllegalArgumentException();
                stream.write(bytes);remaining-=bytes.length;
                if(remaining==0){
                    stream.close();
                    runOnUiThread(()->{
                        if(output!=stream)return;
                        output=null;
                        if(outgoing!=null)openShareSheet();else finishSave("saved");
                    });
                }else runOnUiThread(this::requestChunk);
            }catch(Exception e){runOnUiThread(()->finishSave("error"));}
        });
    }
    @Override protected void onActivityResult(int request,int result,Intent data){
        super.onActivityResult(request,result,data);
        if(request==SAVE_FILE&&saveReply!=null){
            if(result!=RESULT_OK||data==null||data.getData()==null){finishSave("cancelled");return;}
            Uri dest=data.getData();
            writer.execute(()->{
                try{
                    OutputStream stream=getContentResolver().openOutputStream(dest,"wt");
                    if(stream==null)throw new IllegalStateException();
                    runOnUiThread(()->{
                        if(saveReply==null){try{stream.close();}catch(Exception ignored){}return;}
                        output=stream;requestChunk();
                    });
                }catch(Exception e){runOnUiThread(()->finishSave("error"));}
            });
        }
        if(request==PICK_FILE && fileCallback!=null){
            Uri[] value=result==RESULT_OK && data!=null && data.getData()!=null?new Uri[]{data.getData()}:null;
            if(result==RESULT_OK&&data!=null&&data.getClipData()!=null){
                value=new Uri[data.getClipData().getItemCount()];
                for(int i=0;i<value.length;i++)value[i]=data.getClipData().getItemAt(i).getUri();
            }
            fileCallback.onReceiveValue(value);
            fileCallback=null;
        }
    }
    @Override public void onRequestPermissionsResult(int req,String[] perms,int[] results){
        super.onRequestPermissionsResult(req,perms,results);
        if(req==GRANT_CAMERA && cameraRequest!=null){
            PermissionRequest request=cameraRequest;cameraRequest=null;
            if(results.length>0 && results[0]==PackageManager.PERMISSION_GRANTED)
                request.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
            else request.deny();
        }
    }
    @Override public void onBackPressed(){
        if(web.canGoBack())web.goBack();else super.onBackPressed();
    }
    @Override protected void onDestroy(){
        if(cameraRequest!=null)cameraRequest.deny();
        if(fileCallback!=null)fileCallback.onReceiveValue(null);
        finishSave("cancelled");
        writer.shutdown();
        web.destroy();
        super.onDestroy();
    }
}
