import urllib.request, urllib.error, json, subprocess, uuid, base64, time
BASE='http://127.0.0.1:2301/api'
def req(method,path,body=None,token=None):
 headers={'Content-Type':'application/json'}
 if token: headers['Authorization']='Bearer '+token
 request=urllib.request.Request(BASE+path,method=method,headers=headers,data=json.dumps(body).encode() if body is not None else None)
 try:
  with urllib.request.urlopen(request,timeout=15) as response:
   raw=response.read(); data=json.loads(raw) if 'application/json' in response.headers.get('Content-Type','') else raw
   return response.status,data,response.headers
 except urllib.error.HTTPError as e:
  raw=e.read()
  try: data=json.loads(raw)
  except: data=raw.decode(errors='replace')
  return e.code,data,e.headers

def ok(method,path,body=None,token=None):
 status,data,headers=req(method,path,body,token)
 assert 200<=status<300,(method,path,status,data)
 return data

def denied(method,path,body=None,token=None,expected=(400,401,403,404)):
 status,data,_=req(method,path,body,token)
 assert status in expected,(method,path,status,data)
 return status

def sql(query):
 return subprocess.check_output(['docker','exec','-i','immich-acl-smoke-db','psql','-U','postgres','-d','immich','-v','ON_ERROR_STOP=1','-At'],input=query.encode()).decode()

password='Ephemeral-ACL-Test-12345!'
adminStatus,admin,_=req('POST','/auth/admin-sign-up',{'email':'admin@acl.test','password':password,'name':'ACL Admin'})
adminToken=ok('POST','/auth/login',{'email':'admin@acl.test','password':password})['accessToken']
if adminStatus >= 300: admin=ok('GET','/users/me',token=adminToken)
users=[]
for name in ['owner','reader']:
 status,user,_=req('POST','/admin/users',{'email':name+'@acl.test','password':password,'name':name,'shouldChangePassword':False,'notify':False},adminToken)
 if status >= 300: user=next(u for u in ok('GET','/admin/users',token=adminToken) if u['email']==name+'@acl.test')
 token=ok('POST','/auth/login',{'email':name+'@acl.test','password':password})['accessToken']
 users.append((user,token))
(owner,ownerToken),(reader,readerToken)=users
library=ok('POST','/libraries',{'name':'Private HTTP test library','ownerId':owner['id']},adminToken)
accessPath='/libraries/'+library['id']+'/access'
assert denied('GET',accessPath,token=ownerToken,expected=(403,))==403
assert denied('PUT',accessPath,{'userIds':[reader['id']]},readerToken,expected=(403,))==403
denied('GET',accessPath,expected=(401,))
rows=ok('GET',accessPath,token=adminToken)
assert all(r['hasAccess']==(r['userId']==owner['id']) for r in rows)
print('PASS: actual HTTP 401/403, administrator-only grants, owner-only defaults',flush=True)
assetId=str(uuid.uuid4())
# All identifiers come from this isolated test instance and are validated before SQL use.
for value in [assetId,owner['id'],reader['id'],library['id']]: uuid.UUID(value)
sql(f"INSERT INTO asset (id, \"ownerId\", type, \"originalPath\", \"fileCreatedAt\", \"fileModifiedAt\", \"localDateTime\", checksum, \"checksumAlgorithm\", \"originalFileName\", \"libraryId\", \"isExternal\") VALUES ('{assetId}', '{owner['id']}', 'IMAGE', '/tmp/immich-acl-smoke.png', now(), now(), now(), decode('1122334455667788990011223344556677889900','hex'), 'sha1', 'acl-smoke.png', '{library['id']}', true); INSERT INTO asset_exif (\"assetId\", \"fileSizeInByte\") VALUES ('{assetId}', 68);")
photo='/assets/'+assetId
assert ok('GET',photo,token=ownerToken)['id']==assetId
denied('GET',photo,token=readerToken); denied('GET',photo+'/original',token=readerToken); denied('GET',photo,token=adminToken)
assert ok('GET','/timeline/libraries',token=readerToken)==[]
print('PASS: actual file and metadata denial; admin role does not bypass library access',flush=True)
album=ok('POST','/albums',{'albumName':'Mixed access test','assetIds':[assetId]},ownerToken)
sql(f"INSERT INTO partner (\"sharedById\", \"sharedWithId\", \"inTimeline\") VALUES ('{owner['id']}', '{reader['id']}', true) ON CONFLICT DO NOTHING; INSERT INTO album_user (\"albumId\", \"userId\", role) VALUES ('{album['id']}', '{reader['id']}', 'viewer');")
denied('GET',photo,token=readerToken)
info=ok('GET','/albums/'+album['id'],token=readerToken)
assert info['assetCount']==0 and info['albumThumbnailAssetId'] is None,info
print('PASS: real partner and shared-album access cannot bypass library grants',flush=True)
ok('PUT',accessPath,{'userIds':[reader['id']]},adminToken)
assert ok('GET',photo,token=readerToken)['id']==assetId
status,binary,headers=req('GET',photo+'/original',token=readerToken)
assert status==200 and isinstance(binary,bytes) and binary.startswith(bytes([137,80,78,71])),(status,binary)
assert 'no-cache' in headers.get('Cache-Control','') or 'no-store' in headers.get('Cache-Control',''),dict(headers)
buckets=ok('GET','/timeline/buckets?visibility=timeline&withPartners=true',token=readerToken)
assert sum(int(b['count']) for b in buckets)==1,buckets
assert len(ok('GET','/timeline/libraries',token=readerToken))==1
assert ok('GET','/albums/'+album['id'],token=readerToken)['assetCount']==1
denied('PUT',photo,{'description':'should not write'},readerToken)
print('PASS: actual grant enables timeline, metadata and PNG download; edits remain denied',flush=True)
link=ok('POST','/shared-links',{'type':'ALBUM','albumId':album['id'],'allowDownload':True},ownerToken)
denied('GET',photo+'/original?key='+link['key'])
info=ok('GET','/shared-links/me?key='+link['key'])
assert not info.get('assets') and not info.get('album',{}).get('assets'),info
print('PASS: public share link does not disclose external photos',flush=True)
# An automatically visible album must not reveal an unrelated user's uploads.
thirdBody={'email':'third@acl.test','password':password,'name':'third','shouldChangePassword':False,'notify':False}
thirdStatus,third,_=req('POST','/admin/users',thirdBody,adminToken)
if thirdStatus>=300: third=next(u for u in ok('GET','/admin/users',token=adminToken) if u['email']=='third@acl.test')
forbiddenLibrary=ok('POST','/libraries',{'name':'Not authorized for reader','ownerId':third['id']},adminToken)
automatic=ok('POST','/albums',{'albumName':'Automatic mixed album','assetIds':[assetId]},ownerToken)
privateId=str(uuid.uuid4()); forbiddenId=str(uuid.uuid4())
for fixtureId,fixtureLibrary in [(privateId,None),(forbiddenId,forbiddenLibrary['id'])]:
 libSql="'"+fixtureLibrary+"'" if fixtureLibrary else 'NULL'
 digest=uuid.uuid4().hex+'12345678'
 sql(f"INSERT INTO asset (id, \"ownerId\", type, \"originalPath\", \"fileCreatedAt\", \"fileModifiedAt\", \"localDateTime\", checksum, \"checksumAlgorithm\", \"originalFileName\", \"libraryId\") VALUES ('{fixtureId}','{third['id']}','IMAGE','/tmp/immich-acl-smoke.png',now(),now(),now(),decode('{digest}','hex'),'sha1','private.png',{libSql}); INSERT INTO asset_exif (\"assetId\", \"fileSizeInByte\") VALUES ('{fixtureId}',68); INSERT INTO album_asset (\"albumId\", \"assetId\") VALUES ('{automatic['id']}','{fixtureId}');")
sql(f"UPDATE album SET \"albumThumbnailAssetId\"='{privateId}' WHERE id='{automatic['id']}';")
# This key must remain absent from an automatic reader's album response.
ok('POST','/shared-links',{'type':'ALBUM','albumId':automatic['id']},ownerToken)
listed=ok('GET','/albums?isShared=true',token=readerToken)
assert automatic['id'] in [a['id'] for a in listed],listed
info=ok('GET','/albums/'+automatic['id'],token=readerToken)
assert info['assetCount']==1 and info['albumThumbnailAssetId']==assetId,info
assert not info.get('sharedLinks'),info
buckets=ok('GET','/timeline/buckets?albumId='+automatic['id']+'&visibility=timeline',token=readerToken)
assert sum(int(b['count']) for b in buckets)==1,buckets
archives=ok('POST','/download/info',{'albumId':automatic['id']},readerToken)
assert [i for archive in archives['archives'] for i in archive['assetIds']]==[assetId],archives
denied('GET','/assets/'+privateId,token=readerToken)
denied('PATCH','/albums/'+automatic['id'],{'albumName':'must not edit'},readerToken)
assert [item['id'] for item in ok('GET','/timeline/libraries',token=readerToken)]==[library['id']]
assert sql(f"SELECT count(*) FROM album_user WHERE \"albumId\"='{automatic['id']}' AND \"userId\"='{reader['id']}';").strip()=='0'
print('PASS: automatic album discovery/read/download without membership, safe cover/counts, hidden unrelated uploads and no edit rights',flush=True)
print('PASS: forbidden library is absent from the selection endpoint',flush=True)
ok('PUT',accessPath,{'userIds':[]},adminToken)
denied('GET','/albums/'+automatic['id'],token=readerToken)
assert automatic['id'] not in [a['id'] for a in ok('GET','/albums?isShared=true',token=readerToken)]
print('PASS: automatic album disappears after its last readable photo is revoked',flush=True)
denied('GET',photo,token=readerToken); denied('GET',photo+'/original',token=readerToken)
assert ok('GET','/timeline/libraries',token=readerToken)==[]
assert ok('GET','/albums/'+album['id'],token=readerToken)['assetCount']==0
assert ok('GET',photo,token=ownerToken)['id']==assetId
print('PASS: actual revocation blocks subsequent files and metadata immediately; owner remains allowed',flush=True)
# Revision 3: exercise the actual stack endpoints and album timeline together.
sql(f"DELETE FROM partner WHERE \"sharedById\"='{owner['id']}' AND \"sharedWithId\"='{reader['id']}';")
childId=str(uuid.uuid4())
sql(f"INSERT INTO asset (id, \"ownerId\", type, \"originalPath\", \"fileCreatedAt\", \"fileModifiedAt\", \"localDateTime\", checksum, \"checksumAlgorithm\", \"originalFileName\") VALUES ('{childId}','{owner['id']}','IMAGE','/tmp/immich-acl-smoke.png',now(),now(),now(),decode('{uuid.uuid4().hex}12345678','hex'),'sha1','stack-child.png'); INSERT INTO asset_exif (\"assetId\", \"fileSizeInByte\") VALUES ('{childId}',68);")
stackAlbum=ok('POST','/albums',{'albumName':'HTTP stack album','assetIds':[assetId,childId]},ownerToken)
stack=ok('POST','/stacks',{'assetIds':[assetId,childId]},ownerToken)
query='?albumId='+stackAlbum['id']+'&withStacked=true'
counts=ok('GET','/timeline/buckets'+query,token=ownerToken)
assert sum(int(b['count']) for b in counts)==1,counts
bucket=ok('GET','/timeline/bucket'+query+'&timeBucket='+counts[0]['timeBucket'],token=ownerToken)
assert bucket['id']==[assetId] and bucket['stack']==[[stack['id'],'2']],bucket
filtered=ok('GET','/stacks/'+stack['id']+'?albumId='+stackAlbum['id']+'&excludedLibraryIds='+library['id'],token=ownerToken)
assert filtered['primaryAssetId']==childId and [a['id'] for a in filtered['assets']]==[childId],filtered
ok('PUT',accessPath,{'userIds':[reader['id']]},adminToken)
partial=ok('GET','/stacks/'+stack['id']+'?albumId='+stackAlbum['id'],token=readerToken)
assert partial['primaryAssetId']==assetId and [a['id'] for a in partial['assets']]==[assetId],partial
denied('PATCH','/stacks/'+stack['id'],{'primaryAssetId':childId},readerToken)
denied('DELETE','/stacks/'+stack['id'],token=readerToken)
ok('PUT',accessPath,{'userIds':[]},adminToken)
denied('GET','/stacks/'+stack['id'],token=readerToken)
ok('DELETE','/stacks/'+stack['id'],token=ownerToken)
counts=ok('GET','/timeline/buckets'+query,token=ownerToken)
assert sum(int(b['count']) for b in counts)==2,counts
print('PASS: actual stack create/read/unstack, grouped album timeline, filter fallback and read-only grants/revocation',flush=True)
print('HTTP SMOKE TEST PASSED',flush=True)
