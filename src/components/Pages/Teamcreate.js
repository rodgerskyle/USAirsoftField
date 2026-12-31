import React, { Component } from 'react';

import { Container, Row, Col, Form, Button, ProgressBar } from 'react-bootstrap/';

import { AuthUserContext, withAuthorization } from '../session';

import logo from '../../assets/usairsoft-small-logo.png';

import { withFirebase } from '../Firebase';

import alticon from '../../assets/team-img-placeholder.png';

import 'react-bootstrap-typeahead/css/Typeahead.css';


import { Helmet } from 'react-helmet-async';
import { deleteObject, getDownloadURL, uploadBytes } from 'firebase/storage';
import { publicFieldTeams } from '../utils/publicStandings';

class TeamCreate extends Component {
    constructor(props) {
        super(props);

        this.onChange = this.onChange.bind(this);
        this.nextPage = this.nextPage.bind(this);

        this.state = {
            authUser: null,
            teamObject: '',
            teamicon: '',
            teamname: "",
            description: '',
            progress: 0,
            image: null,
            url: '',
            uploaded: false,
            complete: false,
            previous: '',
            page: true,
            error: null,
            imgError: true,
        };
    }
    imgRef = React.createRef();

    componentWillUnmount() {
        this.checkTeam?.abort();
        if (this.state.complete === false) {
            if (this.state.uploaded === true) {
                deleteObject(this.props.firebase.teamsPictures(`${this.state.previous}.png`)).then(function () {
                    // File deleted successfully
                }).catch(function (error) {
                    // Uh-oh, an error occurred!
                });
            }
        }
    }

    //Continue to next page assuming all validators are checked
    async nextPage(e) {
        e.preventDefault();
        const id = this.state.teamname.toLowerCase().trim();
        if (!id) return this.setState({ error: 'Team name cannot be empty!' });
        this.checkTeam?.abort();
        this.checkTeam = new AbortController();
        const { signal } = this.checkTeam;
        try {
            const existing = await publicFieldTeams(signal, id);
            if (signal.aborted || this.state.teamname.toLowerCase().trim() !== id) return;
            this.setState(existing ? { error: 'Team name already exists! Please enter another name.' } : { page: false, error: null });
        } catch {
            if (!signal.aborted) this.setState({ error: 'Could not check the team directory. Please retry.' });
        }
    }

    previousPage(e) {
        e.preventDefault();
        this.setState({ page: !this.state.page, error: "" })
    }


    //create team
    createTeam(e, team) {
        e.preventDefault();

        const { image, uploaded, previous, imgError, error, teamname } = this.state;

        if (image !== null && imgError === false && error === null && team === "") {

            var t_name = teamname.toString().toLowerCase().trim();

            //Handling the case if a user had previously uploaded an image
            if (uploaded === true) {
                deleteObject(this.props.firebase.teamsPictures(`${previous}.png`)).then(function () {
                    // File deleted successfully
                }).catch(function (error) {
                    // Uh-oh, an error occurred!
                });
            }
            //Create message to show they were removed and reset input box
            var createTeam = this.props.firebase.createTeam();
            createTeam({
                teamname: this.state.teamname.trim(), description: this.state.description, user_team: team
            }).then((result) => {
                // Read result of the Cloud Function.
                var update = result.data.message;
                if (update === "Complete") {
                    //If team was created without issue set completion to true
                    const uploadTask = uploadBytes(this.props.firebase.teamsPictures(`${t_name}.png`), (image));
                    uploadTask.on(
                        "state_changed",
                        snapshot => {
                            // progress function ...
                            const progress = Math.round(
                                (snapshot.bytesTransferred / snapshot.totalBytes) * 100
                            );
                            this.setState({ progress });
                        },
                        error => {
                            // Error function ...
                            this.setState({ error })
                        },
                        () => {
                            // complete function ...
                            getDownloadURL(this.props.firebase
                                .teamsPictures(`${t_name}.png`))
                                .then(url => {
                                    this.setState({ url });
                                });
                            this.setState({
                                uploaded: true,
                                previous: t_name,
                                complete: true
                            }, function () {
                                window.location.href = "/teams";
                            })
                        })
                }
            }).catch(function (error) {
                console.log(error)
            })
        }
        else {
            this.setState({ error: "You must upload an image first." })
        }
    }

    handleChange = e => {
        if (e.target.files[0]) {
            const image = e.target.files[0];
            const url = URL.createObjectURL(e.target.files[0])
            this.setState({ image, url })
        }
    }

    // Checks dimensions of uploaded image
    checkDimensions = () => {
        // Width needs to be 654, height needs to be 192
        var height = this.imgRef.current.naturalHeight
        var width = this.imgRef.current.naturalWidth
        if (width === 654 && height === 192) {
            // Good to go
            this.setState({ imgError: false, error: null })
        }
        else {
            // Image is wrong
            this.setState({
                error: "Wrong dimensions on image, please upload 654x192.",
                imgError: true,
            })
        }
    }

    onChange = event => {
        this.setState({ teamname: event.target.value });
    };

    onChangeDesc = event => {
        this.setState({ description: event.target.value });
    };

    render() {
        const { description, page, teamname, error, imgError } = this.state;


        return (
            <AuthUserContext.Consumer>
                {authUser => (
                    <div className="background-static-all team-form-page">
                        <Helmet>
                            <title>US Airsoft Field: Create Team</title>
                        </Helmet>
                        {authUser.team !== '' ?
                            <Container className="notice-text-container">
                                <Row className="row-success-rp">
                                    <Col className="col-rp">
                                        <Row className="row-notice">
                                            <h2 className="page-header">Team Create Error:</h2>
                                        </Row>
                                        <Row className="row-notice">
                                            <p className="notice-text">You already have a team, you must quit your team first.</p>
                                        </Row>
                                        <Row className="row-notice">
                                            <img src={logo} alt="US Airsoft logo" className="small-logo-home" />
                                        </Row>
                                    </Col>
                                </Row>
                            </Container>
                            : (page ?
                                <Container>
                                    <h2 className="header-teamc">Create your team!</h2>
                                    <Form className="team-manage-text" onSubmit={(e) => this.nextPage(e)}>
                                        <Form.Group controlId="exampleForm.ControlInput1">
                                            <Form.Label>Team Name:</Form.Label>
                                            <Form.Control
                                                type="name"
                                                placeholder="ex: Bandits"
                                                value={teamname}
                                                onChange={(e) => {
                                                    this.onChange(e);
                                                }}
                                            />
                                        </Form.Group>
                                        <Form.Group controlId="exampleForm.ControlTextarea1">
                                            <Form.Label>Add Description Here:</Form.Label>
                                            <Form.Control
                                                as="textarea" rows="3"
                                                placeholder="Tell us about your team!"
                                                value={description}
                                                onChange={(e) => {
                                                    this.onChangeDesc(e);
                                                }}
                                            />
                                            <Button className="next-button" variant="primary" type="submit"
                                            >
                                                Next
                                            </Button>
                                        </Form.Group>
                                    </Form>
                                    <Row>
                                        <Col>
                                            <p className="error-team-create">{this.state.error}</p>
                                        </Col>
                                    </Row>
                                </Container>
                                :
                                <Container>
                                    <p className="team-upload-text">Team Image Upload:</p>
                                    <div>
                                        <img className="team-icon-individual" ref={this.imgRef}
                                            src={this.state.url || alticon} alt=""
                                            onLoad={() => this.checkDimensions()} />
                                    </div>
                                    <Row>
                                        <Col md={6}>
                                            <p className="notice-text-settings"><b>NOTE: </b>Images can only be MAX 5mb </p>
                                            <p className="notice-text-settings">and need to be width 654px by height 192px.</p>
                                            <div className="input-field img-input-teamc">
                                                <Form.Group>
                                                    <Form.File id="team-image-input" onChange={this.handleChange}
                                                        label="Attach Image" accept="image/*" custom data-browse="Upload" />
                                                </Form.Group>
                                            </div>
                                        </Col>
                                    </Row>
                                    {this.state.progress !== 0 ?
                                        <Row>
                                            <Col md={3}>
                                                <ProgressBar animated striped now={this.state.progress} label={`${this.state.progress}%`} />
                                            </Col>
                                        </Row>
                                        : null}
                                    <Row className="row-buttons-teamc">
                                        <Button className="previous-button" variant="primary" onClick={((e) => this.previousPage(e))}
                                        >
                                            Previous
                                        </Button>
                                        <Button className="submit-button" variant="success" onClick={((e) => this.createTeam(e, authUser.team))}
                                            disabled={imgError && !error}>
                                            Submit
                                        </Button>
                                    </Row>
                                    <p className="error-team-create">{this.state.error}</p>
                                </Container>
                            )
                        }
                    </div>
                )
                }
            </AuthUserContext.Consumer>
        )
    }
}

const condition = authUser => !!authUser;

export default withFirebase(withAuthorization(condition)(TeamCreate));

// export default composeHooks(
//     withFirebase,
//     withAuthorization(condition),
//     )(TeamCreate);