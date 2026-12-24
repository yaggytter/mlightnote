# 高音質シンセの音源（SoundFont）

「高音質シンセ」は、S. Christian Collins 氏の **GeneralUser GS** を音源に使います。このリポジトリでは再配布していないので、**ビルドする人が自分でダウンロードして**、ここに置いてください。

1. 作者のサイト <https://www.schristiancollins.com/generaluser> から GeneralUser GS をダウンロードする。
2. 中にある `.sf2` ファイルを、次の名前でこのフォルダーに置く。

   ```text
   soundfont/GeneralUser-GS.sf2
   ```

3. いつもどおりビルドする（`make deploy` または `npm run build --workspace mlightnote-web`）。開発サーバーは起動し直す。

動作を確認した版：2.0.3（32,319,396 バイト）。SF2 形式だけに対応します（圧縮形式の `.sf3` は使えません）。

- **置かなくてもビルドできます。** 警告が出て、高音質シンセを選べないサイトになります（内蔵シンセで再生できます）。
- `.sf2` は `.gitignore` で除外しています。コミットしないでください。
- ビルドすると、音源は 16 MiB ごとに分けて `web/dist/assets/soundfont-*.bin` に入ります。**公開すると、サイトの訪問者に音源を配ることになります。** 公開する前に、GeneralUser GS のライセンス（ダウンロードしたファイルに付属）を確認してください。
