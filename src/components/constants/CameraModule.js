import React, { Component } from 'react';
import jsPDF from "jspdf";

//Taken from MArtin

import Camera, { FACING_MODES, IMAGE_TYPES } from 'react-html5-camera-photo';
import 'react-html5-camera-photo/build/css/index.css';
import ImagePreview from './ImagePreview';
import { withFirebase } from '../Firebase';
import { onValue } from "firebase/database";

import { uploadBytes } from "firebase/storage";

import Snackbar from '@mui/material/Snackbar';
import Alert from '@mui/material/Alert';
import { appendWaiverParticipant } from '../Pages/Rentals/utils/waiverRentalParticipant';
import { scanBookings, scanCheckInGroups, scanDay, scanFileStem, scanRentals } from './scanWaiverParties';

const max_width = 595;
const max_height = 842

// The dimensions are in millimeters.
const A4_PAPER_DIMENSIONS = {
  width: 210,
  height: 297,
};

const A4_PAPER_RATIO = A4_PAPER_DIMENSIONS.width / A4_PAPER_DIMENSIONS.height;

// Calculates the best possible position of an image on the A4 paper format,
// so that the maximal area of A4 is used and the image ratio is preserved.
const imageDimensionsOnA4 = (dimensions) => {
  const isLandscapeImage = dimensions.width >= dimensions.height;

  // If the image is in landscape, the full width of A4 is used.
  if (isLandscapeImage) {
    return {
      width: A4_PAPER_DIMENSIONS.width,
      height:
        A4_PAPER_DIMENSIONS.width / (dimensions.width / dimensions.height),
    };
  }

  // If the image is in portrait and the full height of A4 would skew
  // the image ratio, we scale the image dimensions.
  const imageRatio = dimensions.width / dimensions.height;
  if (imageRatio > A4_PAPER_RATIO) {
    const imageScaleFactor =
      (A4_PAPER_RATIO * dimensions.height) / dimensions.width;

    const scaledImageHeight = A4_PAPER_DIMENSIONS.height * imageScaleFactor;

    return {
      height: scaledImageHeight,
      width: scaledImageHeight * imageRatio,
    };
  }

  // The full height of A4 can be used without skewing the image ratio.
  return {
    width: A4_PAPER_DIMENSIONS.height / (dimensions.height / dimensions.width),
    height: A4_PAPER_DIMENSIONS.height,
  };
};



class CameraModule extends Component {
  state = {
    photo: null,
    fullname: "",
    selectedGroup: [],
    rentals: [],
    bookings: [],
    checkIns: [],
    sources: {},
    uploading: false,
    error: null,
    success: null,
    blob: null,
  }

  componentDidMount() {
    this.loadParties();
    window.addEventListener('focus', this.onFocus);
  }

  componentWillUnmount() {
    window.removeEventListener('focus', this.onFocus);
    this.stopParties();
  }

  stopParties = () => {
    this.checkInRequest?.abort();
    this.unsubscribeRentalGroups?.();
    this.unsubscribeCalendar?.();
    this.bookingVersion = (this.bookingVersion || 0) + 1;
  }

  source = (key, rows, status) => {
    this.setState(state => ({
      [key]: rows,
      sources: { ...state.sources, [key]: status },
    }));
  }

  loadParties = () => {
    this.stopParties();
    this.day = scanDay();
    this.source('rentals', [], 'loading');
    this.source('bookings', [], 'loading');
    this.unsubscribeRentalGroups = onValue(this.props.firebase.rentalGroups(),
      snapshot => this.source('rentals', scanRentals(snapshot.val()), 'ready'),
      () => this.source('rentals', [], 'unavailable'));
    this.unsubscribeCalendar = onValue(this.props.firebase.calendar(), async snapshot => {
      const version = ++this.bookingVersion;
      try {
        const bookings = await scanBookings(snapshot.val());
        if (version === this.bookingVersion) this.source('bookings', bookings, 'ready');
      } catch {
        if (version === this.bookingVersion) this.source('bookings', [], 'unavailable');
      }
    }, () => {
      this.bookingVersion++;
      this.source('bookings', [], 'unavailable');
    });
    this.refreshCheckIns();
  }

  onFocus = () => {
    if (this.day !== scanDay()) this.loadParties();
    else this.refreshCheckIns();
  }

  refreshCheckIns = async () => {
    this.checkInRequest?.abort();
    const request = new AbortController();
    this.checkInRequest = request;
    this.source('checkIns', [], 'loading');
    try {
      const groups = await scanCheckInGroups(this.props.firebase, request.signal, this.day);
      if (!request.signal.aborted) this.source('checkIns', groups, 'ready');
    } catch {
      if (!request.signal.aborted) this.source('checkIns', [], 'unavailable');
    }
  }

  partyOptions = () => {
    const { rentals, bookings, checkIns } = this.state;
    return [...rentals, ...bookings, ...checkIns];
  }

  resizeMe(img) {

    var canvas = document.createElement('canvas');

    var width = img.width;
    var height = img.height;

    // calculate the width and height, constraining the proportions
    if (width > height) {
      if (width > max_width) {
        //height *= max_width / width;
        height = Math.round(height *= max_width / width);
        width = max_width;
      }
    } else {
      if (height > max_height) {
        //width *= max_height / height;
        width = Math.round(width *= max_height / height);
        height = max_height;
      }
    }

    // resize the canvas and draw the image data into it
    canvas.width = width;
    canvas.height = height;
    var ctx = canvas.getContext("2d");
    ctx.drawImage(img, 0, 0, width, height);

    return canvas.toDataURL("image/jpeg", 0.7); // get the data from canvas as 70% JPG (can be also PNG, etc.)

  }

  // Called when the x is clicked in order to retake photo
  handleRetakePhoto = () => {
    this.setState({
      photo: null
    })
  }

  handleAcceptPhoto = async (unselectedText) => {
    const { imgWidth, imgHeight, fullname, selectedGroup } = this.state

    const trimmedFullname = fullname.trim().replace(/\s+/g, ' ');
    if (trimmedFullname === "") {
      this.setState({ error: "Please enter the full name for this waiver." })
      return;
    }

    if (this.state.uploading || this.saving) return;

    if (trimmedFullname.length < 2 || trimmedFullname.length > 120 || /[/\\]/.test(trimmedFullname)) {
      this.setState({ error: "Enter a name between 2 and 120 characters without slashes." });
      return;
    }
    const selected = selectedGroup[0];
    const current = selected && this.partyOptions().find(option => option.id === selected.id);
    // A rental key can be reused. Never retarget an old selection to a new form.
    if (unselectedText || (selected && (!current || current.label !== selected.label ||
        JSON.stringify(current.rental) !== JSON.stringify(selected.rental)))) {
      this.setState({ error: "Select a current party or rental from the list, or clear the search." });
      return;
    }

    this.saving = true;
    this.setState({ uploading: true, error: null });
    let waiverUploaded = false;

    try {
      const doc = new jsPDF()

      const imageDimensions = imageDimensionsOnA4({
        width: imgWidth,
        height: imgHeight
      })

      doc.addImage(
        this.state.blob,
        'JPEG',
        0,
        0,
        imageDimensions.width,
        imageDimensions.height
      )
      const waiverPdf = doc.output("blob");

      const waiverName = scanFileStem(trimmedFullname);
      const metadata = { contentType: 'application/pdf' };
      if (selected) metadata.customMetadata = selected.metadata;
      await uploadBytes(this.props.firebase.nonmembersWaivers(waiverName + '.pdf'), waiverPdf, metadata);
      waiverUploaded = true;

      // Calendar and check-in choices label the scan only. Staff must explicitly
      // select an open rental to add a participant to its roster.
      if (selected?.rental) {
        await appendWaiverParticipant(this.props.firebase, selected.rental, { name: waiverName, gamepass: false });
      }

      this.setState({
        success: "Scan saved. Search by name in Find Waiver to review it for check-in.",
        photo: null,
        fullname: "",
        selectedGroup: [],
        blob: null,
        uploading: false,
      });
    } catch {
      this.setState({
        error: waiverUploaded
          ? "The waiver was uploaded, but it could not be added to the rental group. Please update the group manually."
          : "The waiver could not be uploaded. Please check the connection and try again.",
        photo: waiverUploaded ? null : this.state.photo,
        fullname: waiverUploaded ? "" : this.state.fullname,
        selectedGroup: waiverUploaded ? [] : this.state.selectedGroup,
        blob: waiverUploaded ? null : this.state.blob,
        uploading: false,
      });
    } finally {
      this.saving = false;
    }
  }

  // Set group from typeahead
  setGroup = (val) => {
    this.setState({ selectedGroup: val, error: null })
  }

  // Set full name for text field
  setFullname = (val) => {
    this.setState({ fullname: val })
  }

  handleTakePhotoAnimationDone = (dataUri) => {
    const img = new Image();

    img.onload = () => {
      if (this.day !== scanDay()) this.loadParties();
      this.setState({
        imgWidth: img.naturalWidth,
        imgHeight: img.naturalHeight,
        blob: this.resizeMe(img),
        photo: dataUri
      })
    }
    img.src = dataUri
  }

  handleCameraError = (error) => {
    console.error("Unable to start camera", error);
    this.setState({
      error: "The camera could not be opened. Check this browser's camera permission and make sure the page is using HTTPS."
    });
  }

  render() {
    return (
      <div>
        <div className="div-photo-cm">
          {(this.state.photo)
            ? <ImagePreview
              dataUri={this.state.photo}
              handleRetakePhoto={this.handleRetakePhoto}
              handleAcceptPhoto={this.handleAcceptPhoto}
              setGroup={this.setGroup}
              setFullname={this.setFullname}
              fullname={this.state.fullname}
              selectedGroup={this.state.selectedGroup}
              groups={this.partyOptions()}
              sources={this.state.sources}
              refresh={this.loadParties}
              uploading={this.state.uploading}
            />
            : <Camera
              idealFacingMode={FACING_MODES.ENVIRONMENT}
              isImageMirror={false}
              onTakePhotoAnimationDone={this.handleTakePhotoAnimationDone}
              onCameraError={this.handleCameraError}
              imageType={IMAGE_TYPES.JPG}
              imageCompression={0.92}
            />
          }
        </div>
        <Snackbar open={this.state.error !== null} autoHideDuration={6000} onClose={() => this.setState({ error: null })}>
          <Alert onClose={() => this.setState({ error: null })} severity="error">
            {this.state.error}
          </Alert>
        </Snackbar>
        <Snackbar open={this.state.success !== null} autoHideDuration={6000} onClose={() => this.setState({ success: null })}>
          <Alert onClose={() => this.setState({ success: null })} severity="success">
            {this.state.success}
          </Alert>
        </Snackbar>
      </div>
    )
  }
}

export default withFirebase(CameraModule);
