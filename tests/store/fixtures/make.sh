#!/bin/sh
# Test-only stand-in for Apple's chain (root -> intermediate -> leaf), with the
# App Store marker extensions, so tests can sign their own JWS. Never trusted
# outside tests: the code only trusts Apple Root CA - G3 by fingerprint.
set -e
cd "$(dirname "$0")"
gen() { openssl ecparam -name prime256v1 -genkey -noout -out "$1.key"; }
gen root; gen mid; gen leaf
openssl req -x509 -new -key root.key -subj "/CN=Test Root" -days 36500 -out root.pem \
  -addext "basicConstraints=critical,CA:true" -addext "keyUsage=critical,keyCertSign,cRLSign"
openssl req -new -key mid.key -subj "/CN=Test Intermediate" -out mid.csr
printf "basicConstraints=critical,CA:true\nkeyUsage=critical,keyCertSign,cRLSign\n1.2.840.113635.100.6.2.1=ASN1:NULL\n" > mid.ext
openssl x509 -req -in mid.csr -CA root.pem -CAkey root.key -CAcreateserial -days 36500 -extfile mid.ext -out mid.pem
openssl req -new -key leaf.key -subj "/CN=Test Leaf" -out leaf.csr
printf "basicConstraints=critical,CA:false\nkeyUsage=critical,digitalSignature\n1.2.840.113635.100.6.11.1=ASN1:NULL\n" > leaf.ext
openssl x509 -req -in leaf.csr -CA mid.pem -CAkey mid.key -CAcreateserial -days 36500 -extfile leaf.ext -out leaf.pem
rm -f *.csr *.ext *.srl root.key mid.key
