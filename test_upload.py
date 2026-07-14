import urllib.request
import os

# Create a test PDF
test_pdf = r'C:\Users\milos\Desktop\projekt\Auto\test.pdf'
with open(test_pdf, 'wb') as f:
    f.write(b'%PDF-1.4 test')

# Read the file
with open(test_pdf, 'rb') as f:
    file_data = f.read()

# Build multipart form data
boundary = 'boundary123'
body = (
    '--' + boundary + '\r\n'
    'Content-Disposition: form-data; name="file"; filename="test.pdf"\r\n'
    'Content-Type: application/pdf\r\n\r\n'
).encode() + file_data + ('\r\n--' + boundary + '--\r\n').encode()

req = urllib.request.Request(
    'http://localhost:8000/api/upload',
    data=body,
    headers={
        'Content-Type': 'multipart/form-data; boundary=' + boundary,
    },
    method='POST'
)

try:
    resp = urllib.request.urlopen(req, timeout=30)
    print('Status:', resp.status)
    print('Response:', resp.read().decode())
except Exception as e:
    print('Error:', e)
