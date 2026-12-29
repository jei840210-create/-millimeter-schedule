# 2027 부부 가계부

2027년 부부 가계부 웹 앱 (PWA). 폰 홈 화면에 추가하면 앱처럼 열립니다.

- 주소: https://jei840210-create.github.io/-millimeter-schedule/couple-budget-2027/
- 저장소: https://github.com/jei840210-create/-millimeter-schedule (하위 폴더 `couple-budget-2027/`)

## 기능

- 2026년 12월 ~ 2027년 12월 월별 지출 기록 · 수정 · 삭제
- 항목별 지출(식비 · 장보기 · 외식 · 생활용품 · 교통 · 주거비 · 기타) 통계와 눌러서 모아 보기
- 인용 / 별봉이 구분, 전체 보기
- 월 예산 설정과 진행 바
- 엑셀용 CSV 내보내기 / CSV 가져오기
- 이번 달 내역 요약 복사 (자비스에 붙여넣기)
- 매트 블랙(기본) / 화이트 테마 전환
- 오프라인 셸 (서비스 워커)

## 데이터 저장

이 앱은 서버가 없습니다. 모든 지출 기록과 설정은 **지금 쓰는 기기 브라우저의 `localStorage`** 에만 저장됩니다
(`tx:<id>`, `cfg:budget`, `cfg:theme`). 두 사람의 폰이 자동으로 실시간 동기화되지는 않으며,
이 저장소에는 실제 지출 내역이 들어 있지 않습니다.

## 홈 화면에 추가

- Android Chrome: 주소를 연 뒤 메뉴(⋮) → `앱 설치` 또는 `홈 화면에 추가`
- iPhone Safari: 공유 버튼 → `홈 화면에 추가`

## 파일

- `index.html` — 화면과 아이콘 스프라이트
- `styles.css` — 매트 블랙 / 화이트 테마
- `app.js` — 기록 · 통계 · 예산 · CSV · 복사 · 테마
- `manifest.json`, `sw.js` — PWA 설치와 오프라인 셸
- `icon-192.png`, `icon-512.png` — 앱 아이콘
