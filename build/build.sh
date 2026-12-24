#!/bin/bash

base=$(cd `dirname $0`/.. && pwd)
app='daas'
mode='production'
dist=$base/dist

usage() {
  echo "usage: deploy.sh [-p daas|dfs] [-o <path>] [-m <mode>]"
  exit 0
}

while getopts 'o:p:m:e:' OPT; do
  case $OPT in
  o) dist="$OPTARG" ;;
  p) app="$OPTARG" ;;
  m) mode="$OPTARG" ;;
  e) env="$OPTARG" ;;
  ?) usage ;;
  esac
done

sed -i.bak "s|DAAS_BUILD_NUMBER|$DAAS_BUILD_NUMBER|g" $base/apps/$app/.env

# CI already provides the workspace pnpm version through Corepack.
if ! command -v pnpm >/dev/null 2>&1; then
  npm install -g pnpm@8.5.0 || exit 1
fi

echo "pnpm build:$app --dest $dist --mode $mode"

echo "pnpm version: "
pnpm --version || exit 1

pnpm i || exit 1

# Vue CLI 4 uses Webpack 4 and terser-webpack-plugin 1.x for this release.
# Scope OpenSSL 3 compatibility to the frontend build, excluding installation.
if [[ "$(node -p 'process.versions.openssl.split(".")[0]')" == 3 && " ${NODE_OPTIONS:-} " != *" --openssl-legacy-provider "* ]]; then
  NODE_OPTIONS="${NODE_OPTIONS:+$NODE_OPTIONS }--openssl-legacy-provider"
fi
NODE_OPTIONS="${NODE_OPTIONS:-}" pnpm build:$app --dest "$dist" --mode "$mode" --env $env
