import {
  ImageContainerProperty,
  ListContainerProperty,
  ListItemContainerProperty,
  RebuildPageContainer,
  TextContainerProperty,
} from "@evenrealities/even_hub_sdk";

export const GLASS_WIDTH = 576;
export const GLASS_HEIGHT = 288;
export const FOOTER_Y = 246;
export const FOOTER_HEIGHT = 42;

/**
 * One block of text and nothing else: the empty screen. No header, no footer,
 * no list — used where chrome would only restate that there is nothing to do.
 * Top-aligned with the body of a normal page so the eye lands in the same place.
 */
export function minimalPage(body: string): RebuildPageContainer {
  return new RebuildPageContainer({
    containerTotalNum: 1,
    textObject: [
      new TextContainerProperty({
        xPosition: 0,
        yPosition: 38,
        width: GLASS_WIDTH,
        height: 204,
        borderWidth: 0,
        borderColor: 5,
        borderRadius: 0,
        paddingLength: 4,
        containerID: 1,
        containerName: "message",
        isEventCapture: 1,
        content: body,
      }),
    ],
  });
}

export function textPage(
  body: string,
  footer: string,
  header?: string,
): RebuildPageContainer {
  const texts = [
    new TextContainerProperty({
      xPosition: 0,
      yPosition: 0,
      width: GLASS_WIDTH,
      height: 36,
      borderWidth: 0,
      borderColor: 5,
      borderRadius: 0,
      paddingLength: 4,
      containerID: 1,
      containerName: "header",
      isEventCapture: 0,
      content: header ?? "OKTOSO",
    }),
    new TextContainerProperty({
      xPosition: 0,
      yPosition: 38,
      width: GLASS_WIDTH,
      height: 204,
      borderWidth: 0,
      borderColor: 5,
      borderRadius: 4,
      paddingLength: 4,
      containerID: 2,
      containerName: "body",
      isEventCapture: 1,
      content: body,
    }),
    new TextContainerProperty({
      xPosition: 0,
      yPosition: FOOTER_Y,
      width: GLASS_WIDTH,
      height: FOOTER_HEIGHT,
      borderWidth: 0,
      borderColor: 5,
      borderRadius: 0,
      paddingLength: 4,
      containerID: 3,
      containerName: "footer",
      isEventCapture: 0,
      content: footer,
    }),
  ];
  return new RebuildPageContainer({ containerTotalNum: 3, textObject: texts });
}

export const CHAT_IMAGE_X = 288;
export const CHAT_IMAGE_WIDTH = 288;
export const CHAT_IMAGE_TILE_HEIGHT = 144;
export const CHAT_IMAGE_TOP_ID = 4;
export const CHAT_IMAGE_BOTTOM_ID = 5;
export const CHAT_IMAGE_STATUS_ID = 6;

/**
 * The chat transcript with a right-half image overlay.
 *
 * The six-line body keeps its full width and container IDs so incremental
 * text updates work unchanged; two stacked 288x144 image tiles sit above the
 * text's right half via z-order. While an image loads (or fails) a small text
 * container in the same right half carries the status instead.
 */
export function chatImageOverlayPage(options: {
  header: string;
  body: string;
  footer: string;
  status?: string;
}): RebuildPageContainer {
  const { header, body, footer, status } = options;
  const texts = [
    new TextContainerProperty({
      xPosition: 0,
      yPosition: 0,
      width: GLASS_WIDTH,
      height: 36,
      borderWidth: 0,
      borderColor: 5,
      borderRadius: 0,
      paddingLength: 4,
      containerID: 1,
      containerName: "header",
      isEventCapture: 0,
      zOrderIndex: 0,
      content: header,
    }),
    new TextContainerProperty({
      xPosition: 0,
      yPosition: 38,
      width: GLASS_WIDTH,
      height: 204,
      borderWidth: 0,
      borderColor: 5,
      borderRadius: 4,
      paddingLength: 4,
      containerID: 2,
      containerName: "body",
      isEventCapture: 1,
      zOrderIndex: 1,
      content: body,
    }),
    new TextContainerProperty({
      xPosition: 0,
      yPosition: FOOTER_Y,
      width: GLASS_WIDTH,
      height: FOOTER_HEIGHT,
      borderWidth: 0,
      borderColor: 5,
      borderRadius: 0,
      paddingLength: 4,
      containerID: 3,
      containerName: "footer",
      isEventCapture: 0,
      zOrderIndex: 2,
      content: footer,
    }),
  ];
  const images: ImageContainerProperty[] = [];
  if (status !== undefined) {
    texts.push(
      new TextContainerProperty({
        xPosition: CHAT_IMAGE_X,
        yPosition: 114,
        width: CHAT_IMAGE_WIDTH,
        height: 60,
        borderWidth: 0,
        borderColor: 5,
        borderRadius: 4,
        paddingLength: 8,
        containerID: CHAT_IMAGE_STATUS_ID,
        containerName: "image-status",
        isEventCapture: 0,
        zOrderIndex: 3,
        content: status,
      }),
    );
  } else {
    images.push(
      new ImageContainerProperty({
        xPosition: CHAT_IMAGE_X,
        yPosition: 0,
        width: CHAT_IMAGE_WIDTH,
        height: CHAT_IMAGE_TILE_HEIGHT,
        containerID: CHAT_IMAGE_TOP_ID,
        containerName: "image-top",
        zOrderIndex: 4,
      }),
      new ImageContainerProperty({
        xPosition: CHAT_IMAGE_X,
        yPosition: CHAT_IMAGE_TILE_HEIGHT,
        width: CHAT_IMAGE_WIDTH,
        height: CHAT_IMAGE_TILE_HEIGHT,
        containerID: CHAT_IMAGE_BOTTOM_ID,
        containerName: "image-bottom",
        zOrderIndex: 5,
      }),
    );
  }
  return new RebuildPageContainer({
    containerTotalNum: texts.length + images.length,
    textObject: texts,
    ...(images.length > 0 ? { imageObject: images } : {}),
  });
}

/**
 * The full-screen photo viewer page.
 *
 * Image containers cap at 288x144, so the 576x288 panel is four tiles. Images
 * cannot capture input, so a transparent text layer sits behind them and owns
 * the tap. The caller paints the tiles after rebuilding the page.
 */
export function photoPage(): RebuildPageContainer {
  const capture = new TextContainerProperty({
    xPosition: 0,
    yPosition: 0,
    width: GLASS_WIDTH,
    height: GLASS_HEIGHT,
    borderWidth: 0,
    borderColor: 5,
    borderRadius: 0,
    paddingLength: 0,
    containerID: 1,
    containerName: "capture",
    isEventCapture: 1,
    content: " ",
  });
  const tiles = Array.from({ length: 4 }, (_, index) =>
    new ImageContainerProperty({
      xPosition: (index % 2) * 288,
      yPosition: Math.floor(index / 2) * 144,
      width: 288,
      height: 144,
      containerID: 2 + index,
      containerName: `tile-${index}`,
    }),
  );
  return new RebuildPageContainer({
    containerTotalNum: 1 + tiles.length,
    textObject: [capture],
    imageObject: tiles,
  });
}

/**
 * An app-owned marker list.
 *
 * The visible body never captures input. A one-line catcher owns the gestures,
 * so the firmware has no text to scroll: every swipe is a boundary event and the
 * app moves the marker. The body is clipped if a caller ever overfills it; it
 * is never scrolled.
 */
export function markerPage(
  body: string,
  footer: string,
  header?: string,
): RebuildPageContainer {
  return new RebuildPageContainer({
    containerTotalNum: 4,
    textObject: [
      new TextContainerProperty({
        xPosition: 0,
        yPosition: 38,
        width: GLASS_WIDTH,
        height: 204,
        borderWidth: 0,
        borderColor: 5,
        borderRadius: 0,
        paddingLength: 0,
        containerID: 1,
        containerName: "capture",
        isEventCapture: 1,
        content: " ",
      }),
      new TextContainerProperty({
        xPosition: 0,
        yPosition: 0,
        width: GLASS_WIDTH,
        height: 36,
        borderWidth: 0,
        borderColor: 5,
        borderRadius: 0,
        paddingLength: 4,
        containerID: 2,
        containerName: "header",
        isEventCapture: 0,
        content: header ?? "OKTOSO",
      }),
      new TextContainerProperty({
        xPosition: 0,
        yPosition: 38,
        width: GLASS_WIDTH,
        height: 204,
        borderWidth: 0,
        borderColor: 5,
        borderRadius: 4,
        paddingLength: 4,
        containerID: 3,
        containerName: "body",
        isEventCapture: 0,
        content: body,
      }),
      new TextContainerProperty({
        xPosition: 0,
        yPosition: FOOTER_Y,
        width: GLASS_WIDTH,
        height: FOOTER_HEIGHT,
        borderWidth: 0,
        borderColor: 5,
        borderRadius: 0,
        paddingLength: 4,
        containerID: 4,
        containerName: "footer",
        isEventCapture: 0,
        content: footer,
      }),
    ],
  });
}

/**
 * A list page spec. `showPage` turns it into the app-owned six-line marker
 * list before it reaches the host, so the native list is never painted.
 */
export function listPage(
  header: string,
  items: string[],
  footer: string,
  body?: string,
): RebuildPageContainer {
  const headerHeight = 32;
  const bodyHeight = body ? 56 : 0;
  const bodyY = headerHeight;
  const listY = headerHeight + bodyHeight;
  const listHeight = 244 - listY;
  const texts = [
    new TextContainerProperty({
      xPosition: 0,
      yPosition: 0,
      width: GLASS_WIDTH,
      height: headerHeight,
      borderWidth: 0,
      borderColor: 5,
      borderRadius: 0,
      paddingLength: 4,
      containerID: 1,
      containerName: "header",
      isEventCapture: 0,
      content: header,
    }),
  ];
  if (body) {
    texts.push(
      new TextContainerProperty({
        xPosition: 0,
        yPosition: bodyY,
        width: GLASS_WIDTH,
        height: bodyHeight,
        borderWidth: 0,
        borderColor: 5,
        borderRadius: 0,
        paddingLength: 4,
        containerID: 2,
        containerName: "summary",
        isEventCapture: 0,
        content: body,
      }),
    );
  }
  const list = new ListContainerProperty({
    xPosition: 0,
    yPosition: listY,
    width: GLASS_WIDTH,
    height: listHeight,
    borderWidth: 0,
    borderColor: 5,
    borderRadius: 4,
    paddingLength: 0,
    containerID: body ? 3 : 2,
    containerName: "list",
    isEventCapture: 1,
    itemContainer: new ListItemContainerProperty({
      itemCount: Math.max(1, items.length),
      itemWidth: 568,
      itemName: items.length ? items : ["(empty)"],
      isItemSelectBorderEn: 1,
    }),
  });
  texts.push(
    new TextContainerProperty({
      xPosition: 0,
      yPosition: FOOTER_Y,
      width: GLASS_WIDTH,
      height: FOOTER_HEIGHT,
      borderWidth: 0,
      borderColor: 5,
      borderRadius: 0,
      paddingLength: 4,
      containerID: 4,
      containerName: "footer",
      isEventCapture: 0,
      content: footer,
    }),
  );
  return new RebuildPageContainer({
    containerTotalNum: body ? 4 : 3,
    textObject: texts,
    listObject: [list],
  });
}
