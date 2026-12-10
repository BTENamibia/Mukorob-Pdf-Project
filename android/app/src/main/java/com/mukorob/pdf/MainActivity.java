package com.mukorob.pdf;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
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
import org.json.JSONObject;
import java.io.InputStream;
import java.util.Collections;
import java.util.UUID;

public final class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final int PICK_FILE = 6001;
    private static final int GRANT_CAMERA = 6002;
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
        web.setWebViewClient(new WebViewClient() {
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
                    return assetLoader.shouldInterceptRequest(url);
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
                if(accepted!=null && accepted.length>0 && accepted[0]!=null && !accepted[0].isEmpty()){
                    picker.putExtra(Intent.EXTRA_MIME_TYPES,accepted);
                }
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
    @Override protected void onActivityResult(int request,int result,Intent data){
        super.onActivityResult(request,result,data);
        if(request==PICK_FILE && fileCallback!=null){
            Uri[] value=result==RESULT_OK && data!=null && data.getData()!=null?new Uri[]{data.getData()}:null;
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
        web.destroy();
        super.onDestroy();
    }
}
