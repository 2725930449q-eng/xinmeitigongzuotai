Option Explicit
Dim shell, fso, root, node, i, webOk, apiOk
Set shell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
root = "C:\liangce-workbench"
node = "C:\Users\27259\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe"
If Not fso.FileExists(node) Then node = "node"
shell.CurrentDirectory = root
shell.Run """" & node & """ scripts\supervise-workbench.js", 0, False
webOk = False
apiOk = False
For i = 1 To 80
  WScript.Sleep 1500
  If Not webOk Then webOk = HttpOk("http://127.0.0.1:8080/")
  If Not apiOk Then apiOk = HttpOk("http://127.0.0.1:3000/api/accounts?pageSize=1")
  If webOk And apiOk Then Exit For
Next
shell.Run "http://127.0.0.1:8080", 1, False
Function HttpOk(url)
  On Error Resume Next
  Dim http
  Err.Clear
  Set http = CreateObject("MSXML2.ServerXMLHTTP.6.0")
  http.setTimeouts 1500, 1500, 1500, 1500
  http.open "GET", url, False
  http.send
  HttpOk = (Err.Number = 0 And http.Status > 0)
  On Error GoTo 0
End Function
