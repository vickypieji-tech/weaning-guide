# 팔로워 공유용 이유식 가이드북 (`/share/`)

이 폴더는 **팔로워에게 공유하는 버전**입니다. 루트(`/`)의 본인 전용 사이트와는 별개로 동작합니다.

- 주소: https://vickypieji-tech.github.io/weaning-guide/share/
- 기본 아기 이름: `우리 아기` (팔로워가 설정에서 각자 변경)
- 저장 키(localStorage): `weaning-share-2026-v1` — 루트 사이트의 `weaning-guide-2026-v1`과 섞이지 않습니다.
- 시작일 기본값: `2026-11-27` (설정에서 변경 가능)

## 수정 방법
`share/src/*` 를 고친 뒤 이 폴더에서 `./build.sh` → `share/index.html` 재생성 → main과 gh-pages 양쪽 push.

루트 파일(`/index.html` 등)은 이 버전과 무관하며, 이 폴더가 추가되어도 루트 사이트 동작은 바뀌지 않습니다.
